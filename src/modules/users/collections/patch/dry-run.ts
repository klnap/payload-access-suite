import type { CollectionConfig, Field } from 'payload'

/**
 * Validating application data before an invitation or SuperAdmin exists runs a real `payload.create` inside a
 * transaction that is rolled back (see `assertUserCreatable`). A rollback undoes database writes, not what
 * a host hook does outside the database, and hosts put those effects (email, webhooks, external storage,
 * audit sinks) in the hooks that run after the write. This wraps the host's own after-write hooks so they
 * do not run for that trial; they run once, for the real user. Before-write hooks, field validation and
 * default functions still run, because they are what the trial exists to exercise.
 */
type Args = { req?: { context?: Record<string, unknown> } }
const isTrial = (args: Args) => args.req?.context?.pasDryRun === true

function skipInTrial<A extends Args>(
  hook: (args: A) => unknown,
  whenSkipped: (args: A) => unknown
): (args: A) => unknown {
  return (args) => (isTrial(args) ? whenSkipped(args) : hook(args))
}

type HookList = Array<(args: never) => unknown> | undefined

function wrapList(list: HookList, whenSkipped: (args: never) => unknown): HookList {
  return list?.map((hook) =>
    skipInTrial(hook as (args: Args) => unknown, whenSkipped as (args: Args) => unknown)
  ) as HookList
}

/** Host collection hooks that run after the write: `afterChange`, `afterOperation` and `afterError`. */
export function guardCollectionAfterHooks(
  hooks: CollectionConfig['hooks']
): CollectionConfig['hooks'] {
  if (!hooks) return hooks
  return {
    ...hooks,
    afterChange: wrapList(
      hooks.afterChange as HookList,
      (args) => (args as { doc?: unknown }).doc
    ) as never,
    afterOperation: wrapList(
      hooks.afterOperation as HookList,
      (args) => (args as { result?: unknown }).result
    ) as never,
    afterError: wrapList(hooks.afterError as HookList, () => undefined) as never,
  }
}

/** Host field `afterChange` hooks, at any depth. Fields without one are returned as they are. */
export function guardFieldAfterHooks(fields: Field[]): Field[] {
  return fields.map((field): Field => {
    const f = field as Record<string, unknown>
    let next: Record<string, unknown> | undefined
    const change = (patch: Record<string, unknown>) => {
      next = { ...(next ?? f), ...patch }
    }
    const hooks = f.hooks as { afterChange?: HookList } | undefined
    if (hooks?.afterChange?.length) {
      change({
        hooks: {
          ...hooks,
          afterChange: wrapList(hooks.afterChange, (args) => (args as { value?: unknown }).value),
        },
      })
    }
    if (Array.isArray(f.fields)) change({ fields: guardFieldAfterHooks(f.fields as Field[]) })
    if (Array.isArray(f.tabs)) {
      change({
        tabs: (f.tabs as Array<{ fields: Field[] }>).map((tab) => ({
          ...tab,
          fields: guardFieldAfterHooks(tab.fields),
        })),
      })
    }
    if (Array.isArray(f.blockReferences)) {
      // Inline block objects can sit beside slug references; slugs are guarded through `config.blocks`.
      change({
        blockReferences: (f.blockReferences as Array<string | { fields?: Field[] }>).map((ref) =>
          typeof ref === 'object' && Array.isArray(ref.fields)
            ? { ...ref, fields: guardFieldAfterHooks(ref.fields) }
            : ref
        ),
      })
    }
    if (Array.isArray(f.blocks)) {
      change({
        blocks: (f.blocks as Array<{ fields: Field[] }>).map((block) =>
          typeof block === 'object' && Array.isArray(block.fields)
            ? { ...block, fields: guardFieldAfterHooks(block.fields) }
            : block
        ),
      })
    }
    return (next ?? field) as Field
  })
}

/**
 * Referenced blocks live in `config.blocks`, shared by every collection that references them. Returns the
 * blocks list with each block the users collection reaches (directly or through other references) replaced
 * by a copy whose field `afterChange` hooks skip the trial; the host's own block objects are not touched.
 * The flag is only ever set while validating a prospective user, so other collections are unaffected.
 */
export function guardReferencedBlocks<B extends { slug: string; fields: Field[] }>(
  blocks: readonly B[] | undefined,
  userFields: readonly Field[]
): B[] | undefined {
  if (!blocks?.length) return blocks ? [...blocks] : blocks
  const bySlug = new Map(blocks.map((block) => [block.slug, block]))
  const reached = new Set<string>()
  const visit = (fields: readonly Field[]) => {
    for (const field of fields) {
      const f = field as {
        fields?: Field[]
        tabs?: Array<{ fields: Field[] }>
        blocks?: Array<{ fields: Field[] }>
        blockReferences?: Array<string | { slug: string; fields: Field[] }>
      }
      if (f.fields) visit(f.fields)
      for (const tab of f.tabs ?? []) visit(tab.fields)
      for (const block of f.blocks ?? []) visit(block.fields)
      for (const ref of f.blockReferences ?? []) {
        // An inline block object brings its own fields; a slug is resolved through `config.blocks`.
        if (typeof ref === 'object') {
          visit(ref.fields)
          continue
        }
        const slug = ref
        const block = bySlug.get(slug)
        if (block && !reached.has(slug)) {
          reached.add(slug)
          visit(block.fields)
        }
      }
    }
  }
  visit(userFields)
  return blocks.map((block) =>
    reached.has(block.slug) ? { ...block, fields: guardFieldAfterHooks(block.fields) } : block
  )
}
