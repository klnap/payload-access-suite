import type { PayloadRequest } from 'payload'
import type { RolePermissions } from '../../../core/permissions/role-permissions'
import { isPermissionsSubset } from '../../../core/permissions/subset'
import { resolveCallerCeiling } from '../domain/ceiling'
import { effectiveIsSuperAdmin, effectivePermissions } from './can'

type UserDoc = {
  id?: string | number
  roles?: unknown
  isActive?: boolean
  type?: string
}

/** Lower roles cannot read/update users with effectively higher permissions. */
export function canCallerAccessTargetUser(
  caller: UserDoc | null | undefined,
  target: UserDoc | null | undefined
): boolean {
  if (!caller || !target) return false
  if (String(caller.id) === String(target.id)) return true

  const ceiling = resolveCallerCeiling(caller as never)
  if (ceiling === 'super-admin') return true
  if (effectiveIsSuperAdmin(target as never)) return false

  const targetPerms = effectivePermissions(target as never)
  if (!targetPerms) return true
  if (ceiling === null) return false

  return isPermissionsSubset(targetPerms, ceiling as RolePermissions)
}

export async function loadUserForAccessCheck(
  req: PayloadRequest,
  usersSlug: string,
  id: string
): Promise<UserDoc | null> {
  try {
    return (await req.payload.findByID({
      collection: usersSlug,
      id,
      depth: 1,
      overrideAccess: true,
      req,
    })) as UserDoc
  } catch {
    return null
  }
}

/**
 * Targets whose credentials or sessions the caller may act on (password reset, session revocation). A target
 * without roles is reachable only by SuperAdmin: it would otherwise be an account whose permissions the caller's
 * ceiling never checked. One rule for both paths.
 */
export function canManageTargetCredentials(
  caller: UserDoc | null | undefined,
  target: UserDoc | null | undefined
): boolean {
  if (!canCallerAccessTargetUser(caller, target)) return false
  if (effectivePermissions(target as never) == null) {
    return resolveCallerCeiling(caller as never) === 'super-admin'
  }
  return true
}
