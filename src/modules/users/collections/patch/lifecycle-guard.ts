import { APIError, type CollectionConfig, type PayloadRequest } from 'payload'
import { newId } from '../../../../core/identity/ids'
import { SUPER_ADMIN_SYSTEM_ROLE } from '../../../../core/rbac/is-super-admin-role'
import { lockInRequestTransaction } from '../../../../database/postgres/drizzle-access'
import { advisoryLockKey } from '../../../../database/postgres/locks'
import { loadCurrentUserActor } from '../../../../payload/context/current-user-actor'
import { isAnonymousRemoteRequest } from '../../../../payload/context/is-anonymous-remote-request'
import { getInternalOperation } from '../../../../payload/context/operation-als'
import {
  canAccessAdmin,
  canCallerAccessTargetUser,
  effectiveIsSuperAdmin,
  pluginCollectionPermission,
} from '../../../rbac/index'
import { type BeforeChangeHook, roleIdsOf } from './helpers'

type BeforeOperationHook = NonNullable<
  NonNullable<CollectionConfig['hooks']>['beforeOperation']
>[number]
type Membership = {
  roles?: unknown
  isActive?: unknown
  deletedAt?: unknown
  provisioningStatus?: unknown
}

function eligible(user: Membership): boolean {
  return user.isActive === true && user.provisioningStatus === 'none' && user.deletedAt == null
}

/** Lock before Payload reads the target. Existing internal lifecycle services already hold the user lock. */
export function userLifecycleLockHook(): BeforeOperationHook {
  return async ({ args, operation, req }) => {
    if (operation !== 'update' && operation !== 'delete') return
    const id = (args as { id?: unknown }).id
    if (id == null) throw new APIError('Bulk user lifecycle operations are unavailable', 403)
    if (isAnonymousRemoteRequest(req)) return

    const internal = getInternalOperation()?.kind
    if (!internal || internal === 'USER_ROLES_UPDATE') {
      await lockInRequestTransaction(
        req,
        advisoryLockKey({ kind: 'USER_LIFECYCLE_GUARD', userId: String(id) }),
        'User lifecycle operations require a database transaction'
      )
    }
    await lockInRequestTransaction(
      req,
      advisoryLockKey({ kind: 'SUPER_ADMIN_GUARD' }),
      'Super Admin lifecycle operations require a database transaction',
      true
    )
  }
}

/** All single-document updates and deletions share the same database-backed membership check. */
export async function guardUserLifecycle(
  req: PayloadRequest,
  usersSlug: string,
  id: string | number,
  changes: Membership | null
): Promise<boolean> {
  const target = (await req.payload.findByID({
    collection: usersSlug,
    id,
    depth: 1,
    trash: true,
    overrideAccess: true,
    req,
  })) as Membership & { id: string | number; isActive?: boolean }
  const actor = req.user ? await loadCurrentUserActor(req, usersSlug) : undefined
  if (
    req.user &&
    (!canAccessAdmin(actor as never) ||
      !pluginCollectionPermission(
        actor as never,
        usersSlug,
        changes === null ? 'delete' : 'update'
      ) ||
      !canCallerAccessTargetUser(actor, target))
  ) {
    throw new APIError('Cannot manage this user', 403)
  }
  const systemRoles = await req.payload.find({
    collection: 'roles',
    where: { pasSystemRole: { equals: SUPER_ADMIN_SYSTEM_ROLE } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
    req,
  })
  const roleId = systemRoles.docs[0]?.id
  if (roleId == null) return false
  const contains = (roles: unknown) => roleIdsOf(roles).includes(String(roleId))
  const wasMember = contains(target.roles)
  const isMember =
    changes !== null && (changes.roles === undefined ? wasMember : contains(changes.roles))
  const next =
    changes === null
      ? null
      : {
          isActive: changes.isActive === undefined ? target.isActive : changes.isActive,
          provisioningStatus:
            changes.provisioningStatus === undefined
              ? target.provisioningStatus
              : changes.provisioningStatus,
          deletedAt: changes.deletedAt === undefined ? target.deletedAt : changes.deletedAt,
        }
  if (wasMember || isMember) {
    if (req.user && !effectiveIsSuperAdmin(actor as never)) {
      throw new APIError(req.t('accessSuite:rbac:protectedSystemMembership' as never), 403)
    }
    const internal = getInternalOperation()
    const trustedAssignment =
      internal?.kind === 'USER_ROLES_UPDATE' && internal.targetId === String(id)
    if (
      !wasMember &&
      isMember &&
      (!next || !eligible(target) || !eligible(next) || (!req.user && !trustedAssignment))
    ) {
      throw new APIError(
        'Super Admin membership requires an active, provisioned user and authorized assignment',
        403
      )
    }
    if (wasMember && !isMember && changes && !req.user && !trustedAssignment) {
      throw new APIError('Use the protected role assignment operation', 403)
    }
    if (wasMember && eligible(target) && (!isMember || !next || !eligible(next))) {
      const remaining = await req.payload.find({
        collection: usersSlug,
        where: {
          and: [
            { id: { not_equals: id } },
            { roles: { contains: roleId } },
            { isActive: { equals: true } },
            { provisioningStatus: { equals: 'none' } },
          ],
        },
        limit: 1,
        depth: 0,
        overrideAccess: true,
        req,
      })
      if (remaining.docs.length === 0)
        throw new APIError(req.t('accessSuite:rbac:lastSuperAdmin' as never), 409)
    }
  }
  return changes !== null && wasMember !== isMember
}

export function userLifecycleGuardHook(usersSlug: string): BeforeChangeHook {
  return async ({ data, operation, originalDoc, req }) => {
    if (operation !== 'update') return data
    const changed = await guardUserLifecycle(req, usersSlug, originalDoc.id, data)
    return changed ? { ...data, pasSessionGeneration: newId() } : data
  }
}
