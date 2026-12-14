import { deleteUserAuthData } from '../../../../better-auth/persistence/payload/delete-user-auth-data'
import { resolveUsersSlugFromPayload } from '../../../../payload/collections/resolve-users-slug'
import { runWithInternalOperation } from '../../../../payload/context/operation-als'
import { hostPayload } from '../../../../payload/context/payload-host'
import { findDocById } from '../../../../payload/local-api/find-doc-by-id'
import type { HostRuntimeDeps } from '../../../../plugin/runtime/types'

/** Remove invite anchor user that never activated (revoke / expire / re-invite reclaim). */
export async function abandonInviteProvisioningUser(
  host: HostRuntimeDeps,
  userId: string | null | undefined,
  provisioningOperationId?: string
): Promise<void> {
  // Invitations issued without an anchor carry no user id.
  if (!userId) return
  const payload = await hostPayload(host)
  const usersSlug = resolveUsersSlugFromPayload(payload)
  const user = await findDocById<{
    provisioningStatus?: string
    provisioningOperationId?: string
  }>(payload, {
    collection: usersSlug,
    id: userId,
  })
  if (
    user?.provisioningStatus !== 'provisioning' ||
    (provisioningOperationId && user.provisioningOperationId !== provisioningOperationId)
  ) {
    return
  }

  await runWithInternalOperation(
    { kind: 'USER_DELETE', model: 'users', targetId: userId, fields: [] },
    async () => {
      await deleteUserAuthData(payload, userId)
      await payload.delete({
        collection: usersSlug,
        id: userId,
        overrideAccess: true,
        context: { localizedDeleteConfirmed: true },
      })
    }
  )
}
