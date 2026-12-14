import type { RolePermissions } from '../../../core/permissions/role-permissions'
import { isPermissionsSubset } from '../../../core/permissions/subset'
import { isSuperAdminRole } from '../../../core/rbac/is-super-admin-role'
import { effectiveIsSuperAdmin, effectivePermissions, principalEligible } from '../access/can'

type UserLike = {
  roles?: Array<{ name?: string; permissions?: RolePermissions } | string>
  isActive?: boolean
  type?: string
}

export type RoleLike = {
  id?: string | number
  name?: string
  pasSystemRole?: string | null
  permissions?: RolePermissions | null
}

export const ROLE_PERMS_BEYOND_CEILING = 'Cannot grant permissions beyond your own' as const
export const ROLE_CREATE_PERMS_BEYOND_CEILING =
  'Cannot create a role with permissions beyond your own' as const
export const ROLE_OUTSIDE_CEILING = 'Cannot modify a role with permissions beyond your own' as const
export const INVITE_ROLE_BEYOND_CEILING =
  'Cannot invite with a role that has permissions beyond your own' as const
export const INVITE_SYSTEM_ROLE = 'Cannot assign SuperAdmin role via invite' as const

/** Caller's ceiling — SuperAdmin bypasses all subset checks. */
export function resolveCallerCeiling(
  user: UserLike | null | undefined
): RolePermissions | 'super-admin' | null {
  if (!principalEligible(user as never)) return null
  if (effectiveIsSuperAdmin(user)) return 'super-admin'
  return effectivePermissions(user)
}

/**
 * True when caller may assign/view this role's permission bag.
 * SuperAdmin always; non-SuperAdmin needs permissions ⊆ ceiling. SuperAdmin roles never assignable.
 */
export function roleWithinCallerCeiling(
  role: RoleLike,
  ceiling: RolePermissions | 'super-admin' | null
): boolean {
  if (isSuperAdminRole(role)) return false
  if (ceiling === 'super-admin') return true
  return isPermissionsSubset(role.permissions, ceiling)
}

/** Invite / role-picker options capped to caller's ceiling. */
export function filterRolesWithinCeiling<T extends RoleLike>(
  roles: T[],
  user: UserLike | null | undefined
): T[] {
  const ceiling = resolveCallerCeiling(user)
  return roles.filter((r) => roleWithinCallerCeiling(r, ceiling))
}

/** Role ids the caller must not see/manage via list filters (above ceiling + SuperAdmin). */
export function roleIdsOutsideCallerCeiling(
  roles: RoleLike[],
  ceiling: RolePermissions | 'super-admin' | null
): string[] {
  if (ceiling === 'super-admin') return []
  return roles
    .filter((r) => !roleWithinCallerCeiling(r, ceiling))
    .map((r) => String(r.id))
    .filter((id) => id.length > 0 && id !== 'undefined')
}

/** Invite API — throws if any role exceeds caller (or is SuperAdmin). */
export function assertRolesAssignable(roles: RoleLike[], user: UserLike | null | undefined): void {
  const ceiling = resolveCallerCeiling(user)
  for (const role of roles) {
    if (isSuperAdminRole(role)) throw new Error(INVITE_SYSTEM_ROLE)
    if (ceiling === 'super-admin') continue
    if (!roleWithinCallerCeiling(role, ceiling)) {
      throw new Error(INVITE_ROLE_BEYOND_CEILING)
    }
  }
}

/** Role update — caller may only edit roles whose current bag ⊆ ceiling. */
export function assertRoleEditable(role: RoleLike, user: UserLike | null | undefined): void {
  const ceiling = resolveCallerCeiling(user)
  if (ceiling === 'super-admin') return
  if (!user) throw new Error(ROLE_OUTSIDE_CEILING)
  if (isSuperAdminRole(role)) throw new Error(ROLE_OUTSIDE_CEILING)
  if (!roleWithinCallerCeiling(role, ceiling)) {
    throw new Error(ROLE_OUTSIDE_CEILING)
  }
}

/** Roles create/update — throws when permissions exceed caller. */
export function assertRolePermissionsWithinCeiling(
  permissions: RolePermissions | null | undefined,
  user: UserLike | null | undefined,
  operation: 'create' | 'update'
): void {
  const ceiling = resolveCallerCeiling(user)
  if (ceiling === 'super-admin') return
  if (!user) return
  if (isPermissionsSubset(permissions, ceiling)) return
  throw new Error(
    operation === 'create' ? ROLE_CREATE_PERMS_BEYOND_CEILING : ROLE_PERMS_BEYOND_CEILING
  )
}
