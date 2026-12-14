import type { PayloadRequest } from 'payload'
import { nativeRecordId } from '../../../payload/collections/record-id'
import { resolveUsersSlugFromPayload } from '../../../payload/collections/resolve-users-slug'
import { hostPayload } from '../../../payload/context/payload-host'
import type { HostRuntimeDeps } from '../../../plugin/runtime/types'

/**
 * The `users` row is the Better Auth user, so a credential can only be attached once the row exists.
 * Creates the inactive anchor using the collection's ID policy. The caller holds the email lock
 * and binds the returned ID to the invitation in the same transaction.
 */
export async function ensureProvisioningAnchor(
  host: HostRuntimeDeps,
  args: {
    email: string
    firstName: string
    lastName: string
    /** Validated application data (see `applicationUserData`). */
    data?: Record<string, unknown>
    roleIds: string[]
    provisioningOperationId: string
    req: PayloadRequest
    /** Validation only: the caller rolls the transaction back. */
    dryRun?: boolean
  }
): Promise<string> {
  const payload = await hostPayload(host)
  const usersSlug = resolveUsersSlugFromPayload(payload)
  const created = await payload.create({
    collection: usersSlug,
    data: {
      ...args.data,
      email: args.email,
      firstName: args.firstName,
      lastName: args.lastName,
      roles: args.roleIds.map((id) => nativeRecordId(payload, 'roles', id)),
      isActive: false,
      emailVerified: true,
      provisioningStatus: 'provisioning',
      provisioningOperationId: args.provisioningOperationId,
    },
    overrideAccess: true,
    context: { pasOp: 'INVITATION_ACCEPT_PROVISION', ...(args.dryRun ? { pasDryRun: true } : {}) },
    req: args.req,
  })
  return String(created.id)
}
