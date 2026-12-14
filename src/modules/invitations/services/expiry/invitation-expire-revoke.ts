import type { PayloadRequest } from 'payload'
import { sortUnique } from '../../../../core/identity/sort-unique'
import { orderAdvisoryLocks } from '../../../../database/postgres/locks'
import { nativeRecordId } from '../../../../payload/collections/record-id'
import { resolveUsersSlugFromPayload } from '../../../../payload/collections/resolve-users-slug'
import { getRegisteredHost } from '../../../../payload/context/host-registry'
import { runWithInternalOperation } from '../../../../payload/context/operation-als'
import { hostPayload } from '../../../../payload/context/payload-host'
import { findDocById } from '../../../../payload/local-api/find-doc-by-id'
import type { HostRuntimeDeps } from '../../../../plugin/runtime/types'
import { normalizeEmail } from '../../../../shared/email/rendering/email'
import type { InvitationStatus } from '../../domain/state-machine'
import {
  assertInvitationCeiling,
  InvitationCeilingError,
  loadInvitationRevoker,
} from '../assert-invitation-ceiling'
import { transitionInvitation } from '../invitation-transition'
import { abandonInviteProvisioningUser } from '../provisioning/abandon-provisioning-user'

/** Invitation.expire — NO EMAIL (matrix). */
export function createExpireInvitation(host: HostRuntimeDeps) {
  return async function expireInvitation(args: { invitationId: string }) {
    const payload = await hostPayload(host)
    const usersSlug = resolveUsersSlugFromPayload(payload)
    const inv = (await payload.findByID({
      collection: 'invitations',
      id: args.invitationId,
      depth: 0,
      overrideAccess: true,
    })) as {
      status: InvitationStatus
      userId?: string | null
      email: string
      authorizedRoleIds?: string[]
      expiresAt?: string
    } | null
    if (!inv) throw new Error('not found')
    if (inv.status !== 'pending') throw new Error('not pending')

    const roleIds = sortUnique((inv.authorizedRoleIds ?? []).map(String))

    const lockList: Array<
      | { kind: 'EMAIL_PROVISION_GUARD'; email: string }
      | { kind: 'USER_LIFECYCLE_GUARD'; userId: string }
      | { kind: 'ROLE_GUARD'; roleId: string }
    > = [
      { kind: 'EMAIL_PROVISION_GUARD', email: inv.email },
      ...roleIds.map((roleId) => ({
        kind: 'ROLE_GUARD' as const,
        roleId,
      })),
    ]
    if (inv.userId) {
      lockList.push({ kind: 'USER_LIFECYCLE_GUARD', userId: inv.userId })
    }

    return host.withAdvisoryLocks(orderAdvisoryLocks(lockList), async () =>
      runWithInternalOperation(
        {
          kind: 'INVITATION_EXPIRE',
          model: 'invitations',
          targetId: args.invitationId,
          fields: ['status', 'activeUserId', 'terminalReason', 'version'],
        },
        async () => {
          const current = (await payload.findByID({
            collection: 'invitations',
            id: args.invitationId,
            depth: 0,
            overrideAccess: true,
          })) as {
            status: InvitationStatus
            userId?: string | null
            expiresAt?: string
          } | null
          if (current?.status !== 'pending') return { ok: false }
          const expiresAt = new Date(String(current.expiresAt))
          if (
            !Number.isFinite(expiresAt.getTime()) ||
            expiresAt.getTime() > (await host.dbNow()).getTime()
          ) {
            return { ok: false }
          }

          let wasProvisioning = false
          if (current.userId) {
            const user = await findDocById<{ provisioningStatus?: string }>(payload, {
              collection: usersSlug,
              id: current.userId,
            })
            wasProvisioning = user?.provisioningStatus === 'provisioning'
          }
          const done = await transitionInvitation(host, {
            id: args.invitationId,
            from: 'pending',
            to: 'expired',
            terminalReason: 'natural-expiry',
          })
          if (!done.ok) return { ok: false }
          if (wasProvisioning && current.userId) {
            await abandonInviteProvisioningUser(host, current.userId)
          }
          return { ok: true }
        }
      )
    )
  }
}

/** Invitation.revoke — NO EMAIL (matrix). */
export function createRevokeInvitation(host: HostRuntimeDeps) {
  return async function revokeInvitation(args: { invitationId: string }, req?: PayloadRequest) {
    const payload = await hostPayload(host)
    const usersSlug = resolveUsersSlugFromPayload(payload)
    const inv = (await payload.findByID({
      collection: 'invitations',
      id: args.invitationId,
      depth: 0,
      overrideAccess: true,
    })) as {
      status: InvitationStatus
      userId?: string | null
      email: string
      authorizedRoleIds?: string[]
    } | null
    if (!inv) throw new Error('not found')
    if (inv.status !== 'pending') throw new Error('not pending')
    const caller = req && (await loadInvitationRevoker(req))
    if (caller) {
      await assertInvitationCeiling({ payload, caller, authorizedRoleIds: inv.authorizedRoleIds })
    }
    const callerRoles = caller ? revokerRoleIds(caller.roles) : []

    const roleIds = sortUnique((inv.authorizedRoleIds ?? []).map(String))

    const lockList: Array<
      | { kind: 'EMAIL_PROVISION_GUARD'; email: string }
      | { kind: 'USER_LIFECYCLE_GUARD'; userId: string }
      | { kind: 'ROLE_GUARD'; roleId: string }
    > = [
      { kind: 'EMAIL_PROVISION_GUARD', email: inv.email },
      ...(caller ? [{ kind: 'USER_LIFECYCLE_GUARD' as const, userId: String(caller.id) }] : []),
      ...sortUnique([...roleIds, ...callerRoles]).map((roleId) => ({
        kind: 'ROLE_GUARD' as const,
        roleId,
      })),
    ]
    if (inv.userId) {
      lockList.push({ kind: 'USER_LIFECYCLE_GUARD', userId: inv.userId })
    }

    return host.withAdvisoryLocks(orderAdvisoryLocks(lockList), async () =>
      runWithInternalOperation(
        {
          kind: 'INVITATION_REVOKE',
          model: 'invitations',
          targetId: args.invitationId,
          fields: ['status', 'activeUserId', 'terminalReason', 'version'],
        },
        async () => {
          const current = (await payload.findByID({
            collection: 'invitations',
            id: args.invitationId,
            depth: 0,
            overrideAccess: true,
          })) as {
            status: InvitationStatus
            userId?: string | null
            email?: string
            authorizedRoleIds?: string[]
          } | null
          if (current?.status !== 'pending') throw new Error('not pending')
          const currentRoleIds = sortUnique((current.authorizedRoleIds ?? []).map(String))
          if (
            normalizeEmail(String(current.email ?? '')) !== normalizeEmail(inv.email) ||
            String(current.userId ?? '') !== String(inv.userId ?? '') ||
            currentRoleIds.join('\0') !== roleIds.join('\0')
          ) {
            throw new Error('invitation changed; retry')
          }
          if (req) {
            const caller = await loadInvitationRevoker(req)
            if (revokerRoleIds(caller.roles).join('\0') !== callerRoles.join('\0')) {
              throw new InvitationCeilingError('Caller permissions changed; retry')
            }
            await assertInvitationCeiling({
              payload,
              caller,
              authorizedRoleIds: current.authorizedRoleIds,
            })
          }

          let wasProvisioning = false
          if (current.userId) {
            const user = await findDocById<{ provisioningStatus?: string }>(payload, {
              collection: usersSlug,
              id: current.userId,
            })
            wasProvisioning = user?.provisioningStatus === 'provisioning'
          }
          const done = await transitionInvitation(host, {
            id: args.invitationId,
            from: 'pending',
            to: 'superseded',
            terminalReason: 'revoke',
          })
          if (!done.ok) throw new Error('cas miss')
          if (wasProvisioning && current.userId) {
            await abandonInviteProvisioningUser(host, current.userId)
          }
          return { ok: true }
        }
      )
    )
  }
}

function revokerRoleIds(roles: unknown): string[] {
  return sortUnique(
    Array.isArray(roles)
      ? roles.map((role) => String(role && typeof role === 'object' ? role.id : role))
      : []
  )
}

export function revokeInvitationForRequest(req: PayloadRequest, id: string | number) {
  const invitationId = String(nativeRecordId(req.payload, 'invitations', id))
  return createRevokeInvitation(getRegisteredHost(req.payload))({ invitationId }, req)
}
