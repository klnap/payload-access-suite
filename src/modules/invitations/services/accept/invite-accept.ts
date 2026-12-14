import { sql } from 'drizzle-orm'
import { createLocalReq } from 'payload'
import type { AuthUsersFacade } from '../../../../better-auth/auth-users'
import { deleteUserAuthData } from '../../../../better-auth/persistence/payload/delete-user-auth-data'
import { assertCredentialAccountExists } from '../../../../better-auth/security/postconditions'
import { newId } from '../../../../core/identity/ids'
import {
  passwordPolicyMessage,
  resolveProvisionPassword,
} from '../../../../core/identity/password-policy'
import { normalizePersonName } from '../../../../core/identity/person-name'
import { sortUnique } from '../../../../core/identity/sort-unique'
import { isSuperAdminRole } from '../../../../core/rbac/is-super-admin-role'
import { payloadDrizzle, quotedTableName } from '../../../../database/postgres/drizzle-access'
import { orderAdvisoryLocks } from '../../../../database/postgres/locks'
import { nativeRecordId } from '../../../../payload/collections/record-id'
import { resolveUsersSlugFromPayload } from '../../../../payload/collections/resolve-users-slug'
import { runWithInternalOperation } from '../../../../payload/context/operation-als'
import { hostPayload } from '../../../../payload/context/payload-host'
import { findDocById } from '../../../../payload/local-api/find-doc-by-id'
import type { HostRuntimeDeps } from '../../../../plugin/runtime/types'
import { normalizeEmail } from '../../../../shared/email/rendering/email'
import { applicationUserData, ensureProvisioningAnchor } from '../../../users/index'
import type { InvitationAcceptanceResult } from '../../config/types'
import { type InvitationStatus, isLiveInvitation } from '../../domain/state-machine'
import { abandonInviteProvisioningUser } from '../provisioning/abandon-provisioning-user'
import { readDurableInvitationAcceptance } from './read-durable-acceptance'

/**
 * Provision a credential under lifecycle locks, then atomically activate the user and accept the invite.
 */
export function createAcceptInvite(
  host: HostRuntimeDeps,
  facade: AuthUsersFacade,
  auth: {
    $context: Promise<{
      internalAdapter: {
        findVerificationValue: (
          id: string
        ) => Promise<{ value: string; invitationId?: string } | null>
      }
    }>
  }
) {
  return async function acceptInvite(args: {
    invitationId: string
    token: string
    password?: string
    request?: Request
  }): Promise<InvitationAcceptanceResult> {
    let generatedPassword: string | undefined
    let password: string
    try {
      const resolved = resolveProvisionPassword(args.password)
      password = resolved.password
      if (resolved.generated) generatedPassword = password
    } catch (err) {
      const message = err instanceof Error ? err.message : passwordPolicyMessage()
      return { error: 'invalid_password', message }
    }
    const payload = await hostPayload(host)
    const usersSlug = resolveUsersSlugFromPayload(payload)
    const invitation = (await findDocById(payload, {
      collection: 'invitations',
      id: args.invitationId,
    })) as {
      userId?: string
      email: string
      firstName?: string
      lastName?: string
      userData?: unknown
      status: InvitationStatus
      activeUserId?: string | null
      expiresAt: string
      version?: number
      authorizedRoleIds?: string[]
      roleId?: string
    } | null
    if (!invitation) return { error: 'invalid_invite' }

    const email = normalizeEmail(String(invitation.email))
    const firstName = normalizePersonName(invitation.firstName)
    const lastName = normalizePersonName(invitation.lastName)
    if (!firstName || !lastName) return { error: 'invalid_invite' }
    const roleIds = sortUnique(
      Array.isArray(invitation.authorizedRoleIds) && invitation.authorizedRoleIds.length > 0
        ? invitation.authorizedRoleIds.map(String)
        : invitation.roleId
          ? [String(invitation.roleId)]
          : []
    )

    const roleDocs = await Promise.all(
      roleIds.map((rid) =>
        payload
          .findByID({ collection: 'roles', id: rid, depth: 0, overrideAccess: true })
          .catch(() => null)
      )
    )
    if (roleDocs.some((role) => !role || isSuperAdminRole(role as { name?: string }))) {
      return { error: 'invalid_invite' }
    }

    const now = await host.dbNow()
    if (
      !isLiveInvitation({
        status: invitation.status,
        activeUserId: invitation.activeUserId,
        userId: invitation.userId,
        expiresAt: new Date(String(invitation.expiresAt)),
        now,
      })
    ) {
      return { error: 'invalid_invite' }
    }

    const provisioningOperationId = newId()

    const lockList: Array<
      | { kind: 'EMAIL_PROVISION_GUARD'; email: string }
      | { kind: 'USER_LIFECYCLE_GUARD'; userId: string }
      | { kind: 'ROLE_GUARD'; roleId: string }
    > = [
      { kind: 'EMAIL_PROVISION_GUARD', email },
      ...(invitation.userId
        ? [{ kind: 'USER_LIFECYCLE_GUARD' as const, userId: invitation.userId }]
        : []),
      ...roleIds.map((roleId) => ({ kind: 'ROLE_GUARD' as const, roleId })),
    ]
    const gate = await host.withAdvisoryLocks(orderAdvisoryLocks(lockList), async () => {
      const existingUser = await payload.find({
        collection: usersSlug,
        where: { email: { equals: email } },
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })
      const anchor = existingUser.docs[0] as
        | {
            id: string | number
            isActive?: boolean
            provisioningStatus?: string
          }
        | undefined
      if (anchor && (anchor.isActive !== false || anchor.provisioningStatus !== 'provisioning')) {
        return { error: 'conflict' as const }
      }

      const ctx = await auth.$context
      const verification = await ctx.internalAdapter.findVerificationValue(`invite:${args.token}`)
      const isMatch =
        verification &&
        (verification.value === args.invitationId ||
          verification.invitationId === args.invitationId ||
          (invitation.userId && verification.value === invitation.userId))
      if (!isMatch) {
        return { error: 'invalid_token' as const }
      }

      const inv2 = (await payload.findByID({
        collection: 'invitations',
        id: args.invitationId,
        depth: 0,
        overrideAccess: true,
      })) as typeof invitation
      const now2 = await host.dbNow()
      if (
        !inv2 ||
        !isLiveInvitation({
          status: inv2.status,
          activeUserId: inv2.activeUserId,
          userId: inv2.userId,
          expiresAt: new Date(String(inv2.expiresAt)),
          now: now2,
        })
      ) {
        return { error: 'invalid_invite' as const }
      }
      if (anchor) {
        return String(anchor.id) === inv2.userId
          ? { userId: String(anchor.id), createdAnchor: false }
          : { error: 'conflict' as const }
      }

      const transactionID = await payload.db.beginTransaction()
      if (transactionID == null) return { error: 'provisioning_failed' as const }
      try {
        const req = await createLocalReq({ req: { transactionID } }, payload)
        const userId = await runWithInternalOperation(
          {
            kind: 'INVITATION_ACCEPT_PROVISION',
            model: 'invitations',
            targetId: args.invitationId,
            fields: ['userId'],
            provisioningOperationId,
          },
          async () => {
            const id = await ensureProvisioningAnchor(host, {
              email,
              firstName,
              lastName,
              data: applicationUserData(payload, usersSlug, invitation.userData ?? undefined),
              roleIds,
              provisioningOperationId,
              req,
            })
            await payload.update({
              collection: 'invitations',
              id: args.invitationId,
              data: { userId: id },
              overrideAccess: true,
              req,
            })
            return id
          }
        )
        await payload.db.commitTransaction(transactionID)
        return { userId, createdAnchor: true }
      } catch {
        await payload.db.rollbackTransaction(transactionID).catch(() => {})
        return { error: 'provisioning_failed' as const }
      }
    })

    if ('error' in gate && gate.error) return gate
    const { userId, createdAnchor } = gate
    const locks = orderAdvisoryLocks([...lockList, { kind: 'USER_LIFECYCLE_GUARD', userId }])

    // Phase B — BA credential
    let createdCredential = false
    // Runs under the lifecycle lock. Removes only an anchor this attempt created and never activated.
    const discardAnchor = () =>
      createdAnchor
        ? abandonInviteProvisioningUser(host, userId, provisioningOperationId)
        : Promise.resolve()
    const cleanupAttempt = async () => {
      if (createdCredential && !createdAnchor) {
        const anchor = await findDocById<{ isActive?: boolean; provisioningStatus?: string }>(
          payload,
          { collection: usersSlug, id: userId }
        )
        if (anchor?.isActive === false && anchor.provisioningStatus === 'provisioning') {
          await deleteUserAuthData(payload, userId)
        }
      }
      await discardAnchor()
    }
    try {
      await host.withAdvisoryLocks(locks, async () => {
        const anchor = await findDocById<{ isActive?: boolean; provisioningStatus?: string }>(
          payload,
          { collection: usersSlug, id: userId }
        )
        if (anchor?.isActive !== false || anchor.provisioningStatus !== 'provisioning') {
          throw new Error('provisioning anchor no longer available')
        }

        const existingCred = await facade.findCredentialAccount(userId)
        if (existingCred) return
        const hash = await facade.hashPassword(password)
        const account = await facade.createCredentialAccount({
          userId,
          passwordHash: hash,
          provisioningOperationId,
        })
        if (!account) throw new Error('credential_failed')
        createdCredential = true
        await assertCredentialAccountExists((id) => facade.findCredentialAccount(id), userId)
      })
    } catch {
      await host.withAdvisoryLocks(locks, cleanupAttempt)
      return { error: 'credential_failed' }
    }

    // Phase C — the shared lock orders acceptance against resend and revoke.
    return host.withAdvisoryLocks(locks, async () => {
      const inv = (await payload.findByID({
        collection: 'invitations',
        id: args.invitationId,
        depth: 0,
        overrideAccess: true,
      })) as typeof invitation
      const verification = await (await auth.$context).internalAdapter.findVerificationValue(
        `invite:${args.token}`
      )
      const isMatch =
        verification &&
        (verification.value === args.invitationId ||
          verification.invitationId === args.invitationId ||
          (inv?.userId && verification.value === inv.userId))
      if (!isMatch) {
        await cleanupAttempt()
        return { error: 'invalid_token' as const }
      }

      const now3 = await host.dbNow()
      if (
        !inv ||
        !isLiveInvitation({
          status: inv.status,
          activeUserId: inv.activeUserId,
          userId: inv.userId,
          expiresAt: new Date(String(inv.expiresAt)),
          now: now3,
        })
      ) {
        await cleanupAttempt()
        return { error: 'conflict' as const }
      }

      const transactionID = await payload.db.beginTransaction()
      if (transactionID === null || transactionID === undefined) {
        await cleanupAttempt()
        return { error: 'provisioning_failed' as const }
      }

      let committed = false
      let commitAttempted = false
      try {
        await runWithInternalOperation(
          {
            kind: 'INVITATION_ACCEPT_PROVISION',
            model: 'invitations',
            targetId: args.invitationId,
            fields: ['status', 'activeUserId', 'terminalReason', 'version', 'userId'],
            userId,
            provisioningOperationId,
          },
          async () => {
            const req = await createLocalReq({ req: { transactionID } }, payload)
            const transactionUser = await payload.update({
              collection: usersSlug,
              id: userId,
              data: {
                roles: roleIds.map((id) => nativeRecordId(payload, 'roles', id)),
                isActive: true,
                provisioningStatus: 'none',
              },
              overrideAccess: true,
              context: { pasOp: 'INVITATION_ACCEPT_PROVISION' },
              req,
            })

            const transactionInvitation = (await payload.update({
              collection: 'invitations',
              id: args.invitationId,
              data: {
                status: 'accepted',
                version: Number(inv.version ?? 1) + 1,
                terminalReason: null,
                userId,
                activeUserId: userId,
              },
              overrideAccess: true,
              req,
            })) as typeof invitation

            const adapter = payload.db as unknown as {
              sessions?: Record<string, { db?: unknown } | undefined>
            }
            const transactionSession = adapter.sessions?.[String(transactionID)]
            if (
              !transactionSession?.db ||
              String(await req.transactionID) !== String(transactionID)
            ) {
              throw new Error('invitation acceptance transaction context was lost')
            }
            const transactionDB = payloadDrizzle(payload, transactionID)
            const transactionUserRows = (await transactionDB.execute(
              sql`SELECT id, is_active, provisioning_status FROM ${sql.raw(quotedTableName(payload, usersSlug))} WHERE id = ${userId}`
            )) as { rows?: Array<Record<string, unknown>> }
            const transactionInvitationRows = (await transactionDB.execute(
              sql`SELECT status, active_user_id FROM ${sql.raw(quotedTableName(payload, 'invitations'))} WHERE id = ${args.invitationId}`
            )) as { rows?: Array<Record<string, unknown>> }
            const persistedUser = transactionUserRows.rows?.[0]
            const persistedInvitation = transactionInvitationRows.rows?.[0]

            // Validate both sides of the lifecycle transition in the same transaction. A
            // committed invitation must never outlive a user that is still only an anchor.
            const finalizedUser = transactionUser as {
              id?: string | number
              isActive?: boolean
              provisioningStatus?: string
            }
            if (
              transactionInvitation?.status !== 'accepted' ||
              String(transactionInvitation?.activeUserId) !== userId ||
              String(finalizedUser.id) !== userId ||
              finalizedUser.isActive !== true ||
              finalizedUser.provisioningStatus !== 'none' ||
              String(persistedUser?.id) !== userId ||
              persistedUser?.is_active !== true ||
              persistedUser?.provisioning_status !== 'none' ||
              persistedInvitation?.status !== 'accepted' ||
              String(persistedInvitation?.active_user_id) !== userId
            ) {
              throw new Error('invitation acceptance state is incomplete inside transaction')
            }
          }
        )
        commitAttempted = true
        await payload.db.commitTransaction(transactionID)
      } catch {
        if (!committed && !commitAttempted) {
          await payload.db.rollbackTransaction(transactionID).catch(() => {})
          await cleanupAttempt()
          return { error: 'provisioning_failed' as const }
        }
        if (commitAttempted) {
          await payload.db.rollbackTransaction(transactionID).catch(() => {})
        }
      }

      if (commitAttempted) {
        let durable: { accepted: boolean; cleanupSafe: boolean }
        try {
          durable = await readDurableInvitationAcceptance({
            payload,
            usersSlug,
            invitationId: args.invitationId,
            userId,
            email,
            provisioningOperationId,
          })
        } catch {
          // A failed independent read cannot distinguish rollback from a lost commit response.
          return { error: 'provisioning_failed' as const }
        }
        committed = durable.accepted
        if (!committed) {
          // Only remove state when an independent connection proves this transaction did not
          // commit and the remaining anchor still carries this attempt's operation identifier.
          if (durable.cleanupSafe) await cleanupAttempt().catch(() => {})
          return { error: 'provisioning_failed' as const }
        }
      }
      if (!committed) return { error: 'provisioning_failed' as const }

      // Acceptance is durable now; the accepted state blocks replay if token cleanup fails.
      try {
        await facade.consumeInviteVerification({
          invitationId: args.invitationId,
          token: args.token,
          userId: inv.userId,
        })
      } catch {
        // Do not turn a committed acceptance into a failed response.
      }

      return {
        status: true,
        userId,
        ...(generatedPassword ? { generatedPassword } : undefined),
      }
    })
  }
}
