import { deleteUserAuthData } from '../../../better-auth/persistence/payload/delete-user-auth-data'
import { resolveUsersSlugFromPayload } from '../../../payload/collections/resolve-users-slug'
import { runWithInternalOperation } from '../../../payload/context/operation-als'
import { hostPayload } from '../../../payload/context/payload-host'
import type { HostRuntimeDeps } from '../../../plugin/runtime/types'

export function createDeleteSharedUser(
  host: HostRuntimeDeps,
  supersedePendingInvitationsForUser: (host: HostRuntimeDeps, userId: string) => Promise<void>
) {
  return async function deleteSharedUser({ userId }: { userId: string }) {
    const payload = await hostPayload(host)
    const usersSlug = resolveUsersSlugFromPayload(payload)
    const locks = [{ kind: 'USER_LIFECYCLE_GUARD' as const, userId }]
    const findUser = () =>
      payload.findByID({
        collection: usersSlug,
        id: userId,
        depth: 0,
        overrideAccess: true,
        disableErrors: true,
      })

    const exists = await host.withAdvisoryLocks(locks, async () => {
      const user = await findUser()
      if (!user) return false
      if (user.provisioningStatus === 'provisioning')
        throw new Error('cannot delete while provisioning')
      // Mark the account ineligible through the same transactional guard as a native deactivation.
      await runWithInternalOperation(
        {
          kind: 'USER_PROVISIONING_UPDATE',
          model: 'users',
          targetId: userId,
          fields: ['isActive', 'provisioningStatus'],
        },
        () =>
          payload.update({
            collection: usersSlug,
            id: userId,
            data: { isActive: false, provisioningStatus: 'deleting' },
            overrideAccess: true,
          })
      )
      await supersedePendingInvitationsForUser(host, userId)
      return true
    })
    if (!exists) return { ok: true }

    await deleteUserAuthData(payload, userId)

    await host.withAdvisoryLocks(locks, async () => {
      const user = await findUser()
      if (!user) return
      if (user.provisioningStatus !== 'deleting') throw new Error('User deletion state changed')
      await runWithInternalOperation(
        { kind: 'USER_DELETE', model: 'users', targetId: userId, fields: [] },
        () =>
          payload.delete({
            collection: usersSlug,
            id: userId,
            overrideAccess: true,
            context: { localizedDeleteConfirmed: true },
          })
      )
    })

    return { ok: true }
  }
}
