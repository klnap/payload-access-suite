import { hasBaAdminSession } from '../../../better-auth/security/admin-session'
import {
  type CollectionGrantOp,
  collectionGrant,
  type GlobalGrantOp,
  globalGrant,
  modelFieldGrant,
  modelGrant,
  nativeFieldGrant,
} from '../../../core/permissions/grants'
import type { FieldOp } from '../../../core/permissions/shape'
import type { PermissionCatalog, PermissionResource } from '../../../core/rbac/permission-catalog'
import { isApiTokenPrincipal } from '../../../core/rbac/principals'
import {
  effectiveIsSuperAdmin,
  effectivePermissions,
  type PermissionPrincipal,
  principalEligible,
} from './can'

/**
 * What a caller needs, as one conjunction: every resource, every operation and every listed field must be
 * authorized. A resource is addressed by its identifier alone (collection slug, global slug or permission model
 * id). `true` requires the entity-level operation; a non-empty array of field paths requires that field operation
 * on every listed field, including the entity authority it depends on.
 */
export type PermissionRequirements = Readonly<
  Record<string, Readonly<Record<string, true | readonly string[]>>>
>

const FIELD_OPS: ReadonlySet<string> = new Set<FieldOp>(['create', 'read', 'update'])

type EntityRequirement = { resource: PermissionResource; op: string }
type FieldRequirement = { resource: PermissionResource; op: FieldOp; path: string }
type Checks = { entity: EntityRequirement[]; fields: FieldRequirement[] }

function plainObject(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null ? (value as Record<string, unknown>) : null
}

/**
 * The own keys of a plain object, each an enumerable string-keyed data property. Symbol keys, non-enumerable
 * properties and accessors make the object malformed (`null`) rather than being skipped, so a requirement
 * can never be evaluated as something weaker than what the caller wrote.
 */
function strictEntries(container: object): [string, unknown][] | null {
  const entries: [string, unknown][] = []
  for (const key of Reflect.ownKeys(container)) {
    const descriptor =
      typeof key === 'string' ? Object.getOwnPropertyDescriptor(container, key) : undefined
    if (
      typeof key !== 'string' ||
      !descriptor ||
      !descriptor.enumerable ||
      !('value' in descriptor)
    ) {
      return null
    }
    entries.push([key, descriptor.value])
  }
  return entries
}

/** The entity operation a field operation depends on, when the resource has one. */
function entityOpForField(resource: PermissionResource, op: FieldOp): string | undefined {
  // A Global has no entity-level create: a new array row is an update of the Global.
  const entityOp = resource.kind === 'global' && op === 'create' ? 'update' : op
  return resource.ops.has(entityOp) ? entityOp : undefined
}

/**
 * Read the caller's object into plain checks, refusing anything the catalog does not define. Only own data
 * properties are read, so inherited or accessor properties can neither add nor hide a requirement. Reading
 * a hostile object (a throwing getter on a Proxy, say) is a malformed requirement, not an authorization error.
 */
function validate(catalog: PermissionCatalog, requirements: unknown): Checks | null {
  try {
    const top = plainObject(requirements)
    const resources = top ? strictEntries(top) : null
    if (!resources || resources.length === 0) return null
    const checks: Checks = { entity: [], fields: [] }
    for (const [id, rawOperations] of resources) {
      const resource = catalog.get(id)
      const operations = plainObject(rawOperations)
      const entries = operations ? strictEntries(operations) : null
      if (!resource || !entries || entries.length === 0) return null
      for (const [op, required] of entries) {
        if (required === true) {
          if (!resource.ops.has(op) && !resource.derivedOps.has(op)) return null
          checks.entity.push({ resource, op })
          continue
        }
        if (!Array.isArray(required) || required.length === 0 || !FIELD_OPS.has(op)) return null
        if (entityOpForField(resource, op as FieldOp) === undefined) return null
        // Index entries plus `length` only: holes and extra own properties are malformed.
        if (Reflect.ownKeys(required).length !== required.length + 1) return null
        for (const path of required) {
          const supported = typeof path === 'string' ? resource.fields.get(path) : undefined
          if (typeof path !== 'string' || !supported?.has(op as FieldOp)) return null
          checks.fields.push({ resource, op: op as FieldOp, path })
        }
      }
    }
    return checks
  } catch {
    return null
  }
}

/**
 * Synchronous evaluation of a principal's Access Suite grants against requirements. It reads only the supplied
 * principal: it does not authenticate it, populate roles, query the database or run native access callbacks.
 * The SuperAdmin passes every valid requirement; an invalid requirement fails for everyone, the SuperAdmin included.
 */
export function createPermissionEvaluator(catalog: PermissionCatalog) {
  return function can(
    user: PermissionPrincipal | null | undefined,
    requirements: PermissionRequirements
  ): boolean {
    const checks = validate(catalog, requirements)
    if (!checks || !principalEligible(user)) return false
    const resources = [...checks.entity, ...checks.fields].map(({ resource }) => resource)
    // Access Suite's own collections are reachable only through an Access Suite admin session, as in native access.
    const session = hasBaAdminSession(user)
    if (resources.some((r) => r.kind === 'collection' && r.machine === 'excluded') && !session) {
      return false
    }
    if (effectiveIsSuperAdmin(user)) return true
    // A machine principal keeps its eligibility rules: no grant counts on a resource it may not hold.
    if (isApiTokenPrincipal(user) && resources.some((r) => r.machine !== 'eligible')) return false
    const perms = effectivePermissions(user)
    if (!perms) return false
    for (const { resource, op } of checks.entity) {
      const { id, kind } = resource
      const granted =
        kind === 'collection'
          ? collectionGrant(perms, id, op as CollectionGrantOp)
          : kind === 'global'
            ? globalGrant(perms, id, op as GlobalGrantOp)
            : modelGrant(perms, id, op)
      if (!granted) return false
    }
    for (const { resource, op, path } of checks.fields) {
      const { id, kind } = resource
      const granted =
        kind === 'model'
          ? modelFieldGrant(perms, id, path, op)
          : nativeFieldGrant(perms, kind === 'collection' ? 'collections' : 'globals', id, path, op)
      if (!granted) return false
    }
    return true
  }
}
