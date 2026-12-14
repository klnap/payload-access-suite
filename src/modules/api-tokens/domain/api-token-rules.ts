import { findNonBooleanGrantLeaf } from '../../../core/permissions/grant-leaves'
import { nativeFieldGrant } from '../../../core/permissions/grants'
import type { RolePermissions } from '../../../core/permissions/role-permissions'
import type { FieldOp } from '../../../core/permissions/shape'
import { isPermissionsSubset } from '../../../core/permissions/subset'
import {
  catalogResource,
  type PermissionCatalog,
  type PermissionResourceKind,
} from '../../../core/rbac/permission-catalog'
import { resolveCallerCeiling } from '../../rbac/index'

export const API_TOKEN_PERMS_BEYOND_CEILING =
  'Cannot give an API token permissions beyond your own' as const
export const API_TOKEN_PERMS_MALFORMED =
  'API token permissions must be true or false grants' as const
const API_TOKEN_PERMS_UNKNOWN_GRANT = 'API token permissions contain unknown grants' as const
export const API_TOKEN_PERMS_UNSAFE_HOST_ACCESS =
  'Cannot delegate API token permissions for a resource with conditional host access' as const

type CallerLike = {
  roles?: Array<{ name?: string; permissions?: RolePermissions } | string>
  isActive?: boolean
  type?: string
  collection?: string
  accessSuiteApiTokenPrincipal?: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function trueGrant(value: unknown): boolean {
  if (value === true) return true
  return isRecord(value) && Object.values(value).some(trueGrant)
}

function addedGrants(current: unknown, previous: unknown): unknown {
  if (current === true) return previous === true ? undefined : true
  if (!isRecord(current)) return undefined
  const before = isRecord(previous) ? previous : {}
  const result = Object.fromEntries(
    Object.entries(current)
      .map(([key, value]) => [key, addedGrants(value, before[key])] as const)
      .filter(([, value]) => value !== undefined)
  )
  return Object.keys(result).length === 0 ? undefined : result
}

function assertKnownMap(
  rawMap: unknown,
  catalog: PermissionCatalog,
  kind: PermissionResourceKind
): void {
  if (!isRecord(rawMap)) return
  for (const [id, rawRow] of Object.entries(rawMap)) {
    if (!isRecord(rawRow)) continue
    const target = catalogResource(catalog, kind, id)
    if (!target || target.machine === 'excluded') {
      if (trueGrant(rawRow)) throw new Error(API_TOKEN_PERMS_UNKNOWN_GRANT)
      continue
    }
    for (const [op, grant] of Object.entries(rawRow)) {
      if (op === 'fields' || grant !== true) continue
      if (!target.ops.has(op)) throw new Error(API_TOKEN_PERMS_UNKNOWN_GRANT)
      if (target.machine === 'unsafe') throw new Error(API_TOKEN_PERMS_UNSAFE_HOST_ACCESS)
    }
    if (!isRecord(rawRow.fields)) continue
    for (const [path, rawFieldOps] of Object.entries(rawRow.fields)) {
      if (!isRecord(rawFieldOps)) continue
      for (const [op, grant] of Object.entries(rawFieldOps)) {
        if (grant !== true) continue
        if (!target.fields.get(path)?.has(op as FieldOp)) {
          throw new Error(API_TOKEN_PERMS_UNKNOWN_GRANT)
        }
        if (target.machine === 'unsafe') throw new Error(API_TOKEN_PERMS_UNSAFE_HOST_ACCESS)
      }
    }
  }
}

function assertKnownGrants(permissions: unknown, catalog: PermissionCatalog): void {
  if (!isRecord(permissions)) throw new Error(API_TOKEN_PERMS_UNKNOWN_GRANT)
  for (const [section, grants] of Object.entries(permissions)) {
    if (section !== 'collections' && section !== 'globals' && section !== 'register') {
      if (trueGrant(grants)) throw new Error(API_TOKEN_PERMS_UNKNOWN_GRANT)
    }
  }
  assertKnownMap(permissions.collections, catalog, 'collection')
  assertKnownMap(permissions.globals, catalog, 'global')
  assertKnownMap(permissions.register, catalog, 'model')
}

// Deleting a denial can restore inherited access without adding a single true
// leaf. Recheck the parent operation (and machine eligibility) for that change.
function tokenAdditions(current: RolePermissions, previous: RolePermissions): RolePermissions {
  const additions = (addedGrants(current, previous) ?? {}) as RolePermissions
  for (const kind of ['collections', 'globals'] as const) {
    for (const [slug, row] of Object.entries(previous[kind] ?? {})) {
      for (const [path, flags] of Object.entries(row?.fields ?? {})) {
        for (const op of ['read', 'create', 'update'] as const) {
          if (flags?.[op] !== false || !nativeFieldGrant(current, kind, slug, path, op)) continue
          const parent = kind === 'globals' && op === 'create' ? 'update' : op
          additions[kind] ??= {}
          const bucket = additions[kind]
          bucket[slug] = { ...bucket[slug], [parent]: true }
        }
      }
    }
  }
  return additions
}

/** Allow removals freely; only newly added grants must fit the actor's current ceiling. */
export function assertApiTokenPermissionsAssignable(
  permissions: unknown,
  previousPermissions: unknown,
  caller: CallerLike | null | undefined,
  catalog: PermissionCatalog
): void {
  if (findNonBooleanGrantLeaf(permissions) !== null) throw new Error(API_TOKEN_PERMS_MALFORMED)
  const current = (permissions ?? {}) as RolePermissions
  const previous = (previousPermissions ?? {}) as RolePermissions
  const additions = tokenAdditions(current, previous)
  if (!trueGrant(additions)) return
  assertKnownGrants(additions, catalog)
  if (caller?.accessSuiteApiTokenPrincipal || caller?.collection === 'api-tokens') {
    throw new Error(API_TOKEN_PERMS_BEYOND_CEILING)
  }
  const ceiling = resolveCallerCeiling(caller)
  if (ceiling === null) throw new Error(API_TOKEN_PERMS_BEYOND_CEILING)
  if (
    ceiling !== 'super-admin' &&
    !isPermissionsSubset(additions, ceiling, { current, previous })
  ) {
    throw new Error(API_TOKEN_PERMS_BEYOND_CEILING)
  }
}
