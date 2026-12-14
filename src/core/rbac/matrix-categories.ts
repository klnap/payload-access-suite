/**
 * Permission matrix categories — presentation only. A category never changes a permission id,
 * stored grant, operation applicability, or authorization check.
 *
 * Resource options resolve property by property: model configuration (`custom.accessSuite` on a collection
 * or global, or the definition of a custom model) > `accessSuite({ permissions: { matrix: { resources } } })` > defaults.
 */

/** Translation keys for the built-in categories; a custom category supplies its own title. */
const DEFAULT_CATEGORY_TITLE_KEYS = {
  resources: 'accessSuite:rbac:matrixSectionResources',
  access: 'accessSuite:rbac:matrixSectionAccess',
  custom: 'accessSuite:rbac:matrixSectionCustom',
} as const

const BUILT_IN_ORDER = ['resources', 'access', 'custom'] as const

type MatrixCategoryId = string

/** One matrix category. Array order in `permissions.matrix.categories` is display order. */
export type RbacMatrixCategory = {
  /** Stable identifier. Built-ins: `resources`, `access`, `custom`. */
  id: MatrixCategoryId
  /** Section title. Omitted for built-ins, which use the translated default. */
  title?: string | Record<string, string>
}

/** Per-resource overrides: model metadata or `permissions.matrix.resources`, keyed by slug or model id. */
export type RbacResourceOptions = {
  /** Row label. Default: Payload's plural label for collections, label for globals and models. */
  title?: string | Record<string, string>
  /** Category id. Default: `resources` (collections, globals), `access` (Access Suite access collections), `custom` (models). */
  category?: MatrixCategoryId
  /** Position within the category; lower first. Unordered resources follow in discovery order. */
  order?: number
}

type MatrixResourceKind = 'collection' | 'global' | 'model'

type MatrixResource = {
  kind: MatrixResourceKind
  id: string
  title: string | Record<string, string> | undefined
  order: number | undefined
}

export type MatrixSection = {
  id: MatrixCategoryId
  title: string | Record<string, string> | undefined
  /** Translation key used when `title` is undefined. */
  titleKey: string | undefined
  resources: MatrixResource[]
}

type KnownResources = {
  collections: readonly string[]
  globals: readonly string[]
  models: readonly string[]
}

/**
 * Validate categories and resource overrides. Throws on duplicate categories, overrides for unknown
 * resources, or resources placed in a category that is neither built-in nor declared.
 */
export function validateMatrixCategories(
  categories: readonly RbacMatrixCategory[] | undefined,
  overrides: Readonly<Record<string, RbacResourceOptions>> | undefined,
  known: KnownResources
): void {
  // Built-in ids may be listed to rename or reorder them; only a repeated listing is a duplicate.
  const listed = new Set<string>()
  for (const category of categories ?? []) {
    if (!category?.id?.trim()) throw new Error('rbac: categories[].id required')
    if (listed.has(category.id)) {
      throw new Error(`rbac: duplicate matrix category "${category.id}"`)
    }
    listed.add(category.id)
  }
  const declared = new Set<string>([...BUILT_IN_ORDER, ...listed])
  const knownIds = new Set([...known.collections, ...known.globals, ...known.models])
  for (const [resource, options] of Object.entries(overrides ?? {})) {
    if (!knownIds.has(resource)) {
      throw new Error(
        `rbac: resources["${resource}"] does not match a collection, global, or model`
      )
    }
    if (options.category !== undefined && !declared.has(options.category)) {
      throw new Error(
        `rbac: resources["${resource}"].category "${options.category}" is not a declared category`
      )
    }
  }
}

/**
 * Build display sections. Each resource's category and title come from its resolved overrides,
 * then the automatic defaults. Built-in categories not listed are appended, so no resource is
 * omitted. Empty sections are dropped.
 */
export function resolveMatrixSections(input: {
  categories?: readonly RbacMatrixCategory[]
  overrides?: Readonly<Record<string, RbacResourceOptions>>
  collections: readonly { slug: string; access?: boolean }[]
  globals: readonly string[]
  models: readonly string[]
}): MatrixSection[] {
  const overrides = input.overrides ?? {}
  const resources: Array<MatrixResource & { category: MatrixCategoryId }> = [
    ...input.collections.map((c) => ({
      kind: 'collection' as const,
      id: c.slug,
      category: overrides[c.slug]?.category ?? (c.access ? 'access' : 'resources'),
      ...pick(overrides[c.slug]),
    })),
    ...input.globals.map((slug) => ({
      kind: 'global' as const,
      id: slug,
      category: overrides[slug]?.category ?? 'resources',
      ...pick(overrides[slug]),
    })),
    ...input.models.map((id) => ({
      kind: 'model' as const,
      id,
      category: overrides[id]?.category ?? 'custom',
      ...pick(overrides[id]),
    })),
  ]

  const order: MatrixCategoryId[] = (input.categories ?? []).map((c) => c.id)
  for (const builtIn of BUILT_IN_ORDER) {
    if (!order.includes(builtIn)) order.push(builtIn)
  }
  for (const resource of resources) {
    if (!order.includes(resource.category)) order.push(resource.category)
  }

  const configured = new Map((input.categories ?? []).map((c) => [c.id, c]))
  const sections: MatrixSection[] = []
  for (const categoryId of order) {
    const members = resources
      .filter((r) => r.category === categoryId)
      .map(({ category: _category, ...resource }, index) => ({ resource, index }))
      .sort((a, b) => {
        const ao = a.resource.order ?? Number.POSITIVE_INFINITY
        const bo = b.resource.order ?? Number.POSITIVE_INFINITY
        return ao === bo ? a.index - b.index : ao - bo
      })
      .map(({ resource }) => resource)
    if (members.length === 0) continue
    const category = configured.get(categoryId)
    sections.push({
      id: categoryId,
      title: category?.title,
      titleKey: category?.title
        ? undefined
        : (DEFAULT_CATEGORY_TITLE_KEYS[categoryId as keyof typeof DEFAULT_CATEGORY_TITLE_KEYS] ??
          DEFAULT_CATEGORY_TITLE_KEYS.custom),
      resources: members,
    })
  }
  return sections
}

function pick(options: RbacResourceOptions | undefined): {
  title: string | Record<string, string> | undefined
  order: number | undefined
} {
  return { title: options?.title, order: options?.order }
}

/**
 * Merge model configuration over plugin configuration, property by property.
 * Model options win; any omitted property falls back to the plugin option.
 */
function mergeResourceOptions(
  model: RbacResourceOptions | undefined,
  plugin: RbacResourceOptions | undefined
): RbacResourceOptions {
  return {
    title: model?.title ?? plugin?.title,
    category: model?.category ?? plugin?.category,
    order: model?.order ?? plugin?.order,
  }
}

/** Model configuration read from `custom.accessSuite` on a collection or global. */
function readModelOptions(custom: unknown): RbacResourceOptions | undefined {
  if (!custom || typeof custom !== 'object') return undefined
  const accessSuite = (custom as { accessSuite?: unknown }).accessSuite
  if (!accessSuite || typeof accessSuite !== 'object') return undefined
  return accessSuite as RbacResourceOptions
}

/**
 * Resolved overrides for every known resource. Model configuration (`custom.accessSuite` on collections and
 * globals, the definition of custom models) wins over `permissions.matrix.resources`, property by property.
 * Unknown configured keys throw, so a typo never silently drops a placement.
 */
export function buildResourceOverrides(input: {
  collections: readonly { slug: string; custom?: unknown }[]
  globals: readonly { slug: string; custom?: unknown }[]
  models: readonly {
    id: string
    category?: string
    title?: string | Record<string, string>
    order?: number
  }[]
  plugin: Readonly<Record<string, RbacResourceOptions>>
}): Record<string, RbacResourceOptions> {
  const known = new Set<string>([
    ...input.collections.map((c) => c.slug),
    ...input.globals.map((g) => g.slug),
    ...input.models.map((m) => m.id),
  ])
  for (const resource of Object.keys(input.plugin)) {
    if (!known.has(resource)) {
      throw new Error(
        `rbac: resources["${resource}"] does not match a collection, global, or model`
      )
    }
  }

  const out: Record<string, RbacResourceOptions> = {}
  const settle = (id: string, model: RbacResourceOptions | undefined) => {
    const merged = mergeResourceOptions(model, input.plugin[id])
    const compact = Object.fromEntries(
      Object.entries(merged).filter(([, value]) => value !== undefined)
    ) as RbacResourceOptions
    if (Object.keys(compact).length > 0) out[id] = compact
  }
  for (const c of input.collections) settle(c.slug, readModelOptions(c.custom))
  for (const g of input.globals) settle(g.slug, readModelOptions(g.custom))
  for (const m of input.models) {
    settle(m.id, { category: m.category, title: m.title, order: m.order })
  }
  return out
}
