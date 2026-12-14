import type { FieldOp, MatrixBlock, PayloadMatrixField } from '../permissions/shape'
import { walkFieldPaths } from '../permissions/shape'
import { collectionEntityMatrixOps } from './collection-matrix-model'
import { globalEntityMatrixOps } from './global-matrix-model'
import type { NormalizedRbacRegisterItem } from './register-model'

/**
 * The one catalog of permission resources: every collection, global and custom permission model that can carry
 * a grant, with the operations and field paths that exist for it. The public `can()` evaluator, API Token grant
 * validation and the token creation UI all read it, so what a resource supports is defined once.
 *
 * A public resource identifier must name exactly one resource. Stored grants stay separated by kind
 * (`collections`, `globals`, `register`); the catalog resolves an identifier to the right section.
 */

export type PermissionResourceKind = 'collection' | 'global' | 'model'

/**
 * Whether an API Token may hold grants on the resource:
 * - `eligible`: yes.
 * - `excluded`: no, it belongs to Access Suite itself.
 * - `unsafe`: no, native access (a callback) the token cannot be proven to satisfy.
 */
type MachineEligibility = 'eligible' | 'excluded' | 'unsafe'

export type PermissionResource = {
  readonly id: string
  readonly kind: PermissionResourceKind
  /** Entity operations that exist as stored grants. */
  readonly ops: ReadonlySet<string>
  /** Operations that are answered by another stored grant (`unlock` by `update`, `readVersions` by `read`). */
  readonly derivedOps: ReadonlyMap<string, string>
  /** Field paths, each with the field operations it supports. */
  readonly fields: ReadonlyMap<string, ReadonlySet<FieldOp>>
  readonly machine: MachineEligibility
}

export type PermissionCatalog = ReadonlyMap<string, PermissionResource>

type RawResource = Record<string, unknown>
type RawBlock = { slug?: unknown; fields?: unknown }

export type PermissionCatalogInput = {
  blocks?: readonly RawBlock[]
  collections?: readonly RawResource[]
  globals?: readonly RawResource[]
  models?: readonly NormalizedRbacRegisterItem[]
  /** Collection slugs owned by Access Suite: they exist in the catalog but never accept token grants. */
  ownedCollections?: ReadonlySet<string>
}

const ALL_FIELD_OPS: readonly FieldOp[] = ['create', 'read', 'update']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasAccessFunction(value: unknown): boolean {
  if (typeof value === 'function') return true
  return isRecord(value) && Object.values(value).some(hasAccessFunction)
}

function hasFieldAccessCallback(
  value: unknown,
  blocks: ReadonlyMap<string, RawBlock>,
  visited = new WeakSet<object>()
): boolean {
  if (!Array.isArray(value)) return false
  return value.some((field) => {
    if (!isRecord(field) || visited.has(field)) return false
    visited.add(field)
    if (
      hasAccessFunction(field.access) ||
      hasFieldAccessCallback(field.fields, blocks, visited) ||
      hasFieldAccessCallback(field.tabs, blocks, visited)
    ) {
      return true
    }

    if (field.type !== 'blocks') return false
    // Payload resolves string references after plugins run.
    const references = field.blockReferences ?? field.blocks
    return (
      Array.isArray(references) &&
      references.some((reference) => {
        const block = typeof reference === 'string' ? blocks.get(reference) : reference
        return !isRecord(block) || hasFieldAccessCallback(block.fields, blocks, visited)
      })
    )
  })
}

function nativeFields(
  raw: RawResource,
  blocks: ReadonlyMap<string, RawBlock>
): Map<string, ReadonlySet<FieldOp>> {
  return new Map(
    walkFieldPaths(
      raw.fields as PayloadMatrixField[] | undefined,
      blocks as ReadonlyMap<string, MatrixBlock>
    ).map((entry) => [entry.path, new Set(entry.ops ?? ALL_FIELD_OPS)])
  )
}

function collectionResource(
  raw: RawResource,
  blocks: ReadonlyMap<string, RawBlock>,
  owned: boolean
): PermissionResource {
  const derived = new Map<string, string>()
  if (raw.auth) derived.set('unlock', 'update')
  if (raw.versions) derived.set('readVersions', 'read')
  return {
    id: String(raw.slug),
    kind: 'collection',
    ops: new Set(collectionEntityMatrixOps(raw as never)),
    derivedOps: derived,
    fields: nativeFields(raw, blocks),
    machine: owned
      ? 'excluded'
      : hasAccessFunction(raw.access) || hasFieldAccessCallback(raw.fields, blocks)
        ? 'unsafe'
        : 'eligible',
  }
}

function globalResource(
  raw: RawResource,
  blocks: ReadonlyMap<string, RawBlock>
): PermissionResource {
  return {
    id: String(raw.slug),
    kind: 'global',
    ops: new Set(globalEntityMatrixOps(raw as never)),
    derivedOps: new Map(raw.versions ? [['readVersions', 'read']] : []),
    fields: nativeFields(raw, blocks),
    machine:
      hasAccessFunction(raw.access) || hasFieldAccessCallback(raw.fields, blocks)
        ? 'unsafe'
        : 'eligible',
  }
}

function modelResource(item: NormalizedRbacRegisterItem): PermissionResource {
  return {
    id: item.id,
    kind: 'model',
    ops: new Set(item.ops ?? ['read']),
    derivedOps: new Map(),
    fields: new Map(
      (item.fields ?? []).map((field) => [
        field.path,
        // A read-only row (allowUpdate false) never supports update, like the matrix column that stays off.
        new Set(
          (field.ops ?? item.fieldOps ?? ALL_FIELD_OPS).filter(
            (op) => !(op === 'update' && field.allowUpdate === false)
          )
        ),
      ])
    ),
    machine: 'eligible',
  }
}

function claim(catalog: Map<string, PermissionResource>, resource: PermissionResource): void {
  const existing = catalog.get(resource.id)
  if (existing && existing.kind !== resource.kind) {
    throw new Error(
      `payload-access-suite: permission resource "${resource.id}" is claimed by both a ${existing.kind} and a ${resource.kind}. ` +
        'A collection slug, a global slug and a permission model id must be unique across kinds because permission requirements address resources by identifier alone; rename one of them.'
    )
  }
  catalog.set(resource.id, resource)
}

/** Build the catalog. Throws when one identifier would name two different kinds of resource. */
export function buildPermissionCatalog(
  input: PermissionCatalogInput
): Map<string, PermissionResource> {
  const catalog = new Map<string, PermissionResource>()
  addPermissionResources(catalog, input)
  return catalog
}

/**
 * Add resources to a catalog under construction. A collection that is already present is replaced, which is how the
 * patched users collection supersedes the host's definition. Collisions across kinds throw.
 */
export function addPermissionResources(
  catalog: Map<string, PermissionResource>,
  input: PermissionCatalogInput
): void {
  const blocks = new Map(
    (input.blocks ?? []).flatMap((block) =>
      typeof block.slug === 'string' ? [[block.slug, block] as const] : []
    )
  )
  const owned = input.ownedCollections ?? new Set<string>()
  for (const raw of input.collections ?? []) {
    if (typeof raw.slug === 'string') {
      claim(catalog, collectionResource(raw, blocks, owned.has(raw.slug)))
    }
  }
  for (const raw of input.globals ?? []) {
    if (typeof raw.slug === 'string') claim(catalog, globalResource(raw, blocks))
  }
  for (const item of input.models ?? []) claim(catalog, modelResource(item))
}

/** The resource only when `id` names one of that kind: a grant section never resolves another kind. */
export function catalogResource(
  catalog: PermissionCatalog,
  kind: PermissionResourceKind,
  id: string
): PermissionResource | undefined {
  const resource = catalog.get(id)
  return resource?.kind === kind ? resource : undefined
}
