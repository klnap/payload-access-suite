import type { RolePermissions } from './role-permissions'
import type { FieldOp } from './shape'

/**
 * The single definition of what a stored grant means once the principal is eligible and not the SuperAdmin.
 * Native access wrappers and the public `can()` evaluator both read grants through these functions, so a
 * question has one answer however it is asked. Every lookup reads an own property only: a polluted
 * `Object.prototype` can never supply a grant.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** An own property of a plain object, or `undefined`. */
function own(container: unknown, key: string): unknown {
  return isRecord(container) && Object.hasOwn(container, key) ? container[key] : undefined
}

type Section = 'collections' | 'globals' | 'register'

function row(perms: RolePermissions, section: Section, id: string): unknown {
  return own(own(perms, section), id)
}

function flag(container: unknown, key: string): boolean | undefined {
  const value = own(container, key)
  return typeof value === 'boolean' ? value : undefined
}

function fieldFlag(entity: unknown, path: string, op: FieldOp): boolean | undefined {
  return flag(own(own(entity, 'fields'), path), op)
}

export type CollectionGrantOp =
  | 'create'
  | 'read'
  | 'update'
  | 'delete'
  | 'publish'
  | 'unlock'
  | 'readVersions'
export type GlobalGrantOp = 'read' | 'update' | 'publish' | 'readVersions'

/** `unlock` is granted by `update` and `readVersions` by `read`: neither is stored on its own. */
export function collectionGrant(
  perms: RolePermissions,
  collection: string,
  op: CollectionGrantOp
): boolean {
  const stored = op === 'unlock' ? 'update' : op === 'readVersions' ? 'read' : op
  return flag(row(perms, 'collections', collection), stored) === true
}

export function globalGrant(perms: RolePermissions, slug: string, op: GlobalGrantOp): boolean {
  const stored = op === 'readVersions' ? 'read' : op
  return flag(row(perms, 'globals', slug), stored) === true
}

/** Custom permission model entity operation: `permissions.register[id][op]`. */
export function modelGrant(perms: RolePermissions, id: string, op: string): boolean {
  return flag(row(perms, 'register', id), op) === true
}

/**
 * Collection or global field. The entity must grant the matching operation (a Global has no `create`:
 * creating an array row is an `update`). An explicit `false` on an ancestor path restricts every
 * descendant, an explicit field value decides, and a field with no value of its own inherits the entity grant.
 */
export function nativeFieldGrant(
  perms: RolePermissions,
  kind: 'collections' | 'globals',
  slug: string,
  path: string,
  op: FieldOp
): boolean {
  const entityGranted =
    kind === 'collections'
      ? collectionGrant(perms, slug, op)
      : globalGrant(perms, slug, op === 'read' ? 'read' : 'update')
  if (!entityGranted) return false
  const entity = row(perms, kind, slug)
  const segments = path.split('.')
  for (let i = 1; i < segments.length; i++) {
    if (fieldFlag(entity, segments.slice(0, i).join('.'), op) === false) return false
  }
  return fieldFlag(entity, path, op) ?? entityGranted
}

/** Custom model field: the entity operation AND an explicit field grant. Fields never inherit. */
export function modelFieldGrant(
  perms: RolePermissions,
  id: string,
  path: string,
  op: FieldOp
): boolean {
  const entity = row(perms, 'register', id)
  return flag(entity, op) === true && fieldFlag(entity, path, op) === true
}
