import type { AuthUsersFacade } from '../../../../better-auth/auth-users'
import { normalizePersonName } from '../../../../core/identity/person-name'
import { sortUnique } from '../../../../core/identity/sort-unique'
import { orderAdvisoryLocks } from '../../../../database/postgres/locks'
import { resolveUsersSlugFromPayload } from '../../../../payload/collections/resolve-users-slug'
import { runWithInternalOperation } from '../../../../payload/context/operation-als'
import { hostPayload } from '../../../../payload/context/payload-host'
import type { HostRuntimeDeps } from '../../../../plugin/runtime/types'
import { normalizeEmail } from '../../../../shared/email/rendering/email'
import { adminAbsoluteUrl } from '../../../../shared/paths/admin-absolute-url'
import { randomBytesBase64Url } from '../../../../shared/runtime/random-bytes'
import { createInvitationExpiresAt } from '../../domain/invitation-ttl'
import { transitionInvitation } from '../invitation-transition'

type PreparedInvite = {
  invitationId: string
  expiresAt: Date
  token: string
  mode: 'create' | 'resend'
  provisionUserId?: string
}

export async function issueInviteReset(
  host: HostRuntimeDeps,
  facade: AuthUsersFacade,
  args: {
    userId?: string
    email: string
    firstName?: string
    lastName?: string
    /** Validated application data for the user the invitation will create (Server API only). */
    userData?: Record<string, unknown>
    roleIds: string[]
    reason: 'create' | 'resend'
    /** Default true. False = mint new link only (copy / reveal). */
    sendEmail?: boolean
    /** Resend: renew this pending/expired row. */
    invitationId?: string
  }
) {
  if (Object.hasOwn(args, 'roleId')) {
    throw new Error('roleId is unsupported; use roleIds')
  }
  const email = normalizeEmail(args.email)
  const roleIds = sortUnique(args.roleIds ?? [])
  if (roleIds.length === 0) throw new Error('authorizedRoleIds required')

  const rate = await host.consumeRateLimit({
    key: `invite:${args.userId ?? email}`,
    limit: 20,
    windowMs: 60 * 60 * 1000,
  })
  if (!rate.allowed) throw new Error('invite rate limit')

  const lockList: Array<
    | { kind: 'EMAIL_PROVISION_GUARD'; email: string }
    | { kind: 'USER_LIFECYCLE_GUARD'; userId: string }
    | { kind: 'ROLE_GUARD'; roleId: string }
  > = [
    { kind: 'EMAIL_PROVISION_GUARD', email },
    ...roleIds.map((roleId) => ({ kind: 'ROLE_GUARD' as const, roleId })),
  ]
  if (args.userId) {
    lockList.push({ kind: 'USER_LIFECYCLE_GUARD', userId: args.userId })
  }

  const prepared = await host.withAdvisoryLocks(orderAdvisoryLocks(lockList), async () => {
    const prepared = await runWithInternalOperation(
      {
        kind: args.reason === 'resend' ? 'INVITATION_RESEND' : 'INVITATION_ISSUE',
        model: 'invitations',
        targetId: 'pending',
        fields: [
          'userId',
          'email',
          'authorizedRoleIds',
          'status',
          'expiresAt',
          'activeUserId',
          'version',
          'inviteLink',
          'firstName',
          'lastName',
          'userData',
        ],
      },
      async (): Promise<PreparedInvite> => {
        const payload = await hostPayload(host)
        const usersSlug = resolveUsersSlugFromPayload(payload)
        const now = await host.dbNow()

        let invitee = {
          firstName: normalizePersonName(args.firstName) ?? '',
          lastName: normalizePersonName(args.lastName) ?? '',
        }
        if (args.userId) {
          // Resends may target an existing user or a provisioning anchor.
          const found = await payload.find({
            collection: usersSlug,
            where: { id: { equals: args.userId } },
            limit: 1,
            depth: 0,
            overrideAccess: true,
          })
          const user = found.docs[0] as
            | { provisioningStatus?: string; firstName?: string; lastName?: string }
            | undefined
          if (user?.provisioningStatus === 'deleting') {
            throw new Error('invite blocked: user deleting')
          }
          if (user) {
            invitee = {
              firstName: normalizePersonName(user.firstName) ?? invitee.firstName,
              lastName: normalizePersonName(user.lastName) ?? invitee.lastName,
            }
          }
        }

        const live = await payload.find({
          collection: 'invitations',
          where: {
            and: [{ email: { equals: email } }, { status: { equals: 'pending' } }],
          },
          limit: 10,
          depth: 0,
          overrideAccess: true,
        })

        if (args.reason === 'create' && live.docs.length > 0) {
          throw new Error('live invitation exists')
        }

        const expiresAt = createInvitationExpiresAt(now, host.invitationExpiresIn)
        const token = randomBytesBase64Url(32)
        const inviteAcceptBase = adminAbsoluteUrl(host.baseURL, host.adminRoute, '/invite/accept')

        if (args.reason === 'resend') {
          type InvRow = {
            id: string
            status?: string
            version?: number
            authorizedRoleIds?: string[]
            userId?: string
            email?: string
          }

          let current: InvRow | null = null
          if (args.invitationId) {
            const byId = (await payload.findByID({
              collection: 'invitations',
              id: args.invitationId,
              depth: 0,
              overrideAccess: true,
            })) as InvRow | null
            if (!byId || (byId.status !== 'pending' && byId.status !== 'expired')) {
              throw new Error('no renewable invitation')
            }
            current = byId
          } else {
            const renewable = await payload.find({
              collection: 'invitations',
              where: {
                and: [
                  { email: { equals: email } },
                  {
                    or: [{ status: { equals: 'pending' } }, { status: { equals: 'expired' } }],
                  },
                ],
              },
              sort: '-updatedAt',
              limit: 1,
              depth: 0,
              overrideAccess: true,
            })
            current = (renewable.docs[0] as InvRow | undefined) ?? null
          }

          if (!current) {
            throw new Error('no renewable invitation')
          }
          if (normalizeEmail(String(current.email ?? '')) !== email) {
            throw new Error('invitation email cannot change during resend')
          }

          const currentRow = current as { firstName?: string; lastName?: string }
          invitee = {
            firstName: normalizePersonName(currentRow.firstName) ?? invitee.firstName,
            lastName: normalizePersonName(currentRow.lastName) ?? invitee.lastName,
          }

          const invitationId = String(current.id)
          const nextRoles =
            roleIds.length > 0
              ? roleIds
              : Array.isArray(current.authorizedRoleIds)
                ? current.authorizedRoleIds.map(String)
                : roleIds
          let provisionUserId = String(current.userId ?? '')
          if (provisionUserId) {
            const foundUser = await payload.find({
              collection: usersSlug,
              where: { id: { equals: provisionUserId } },
              limit: 1,
              depth: 0,
              overrideAccess: true,
            })
            if (foundUser.docs.length === 0) provisionUserId = ''
          }

          if (current.status === 'pending') {
            const invalidated = await transitionInvitation(host, {
              id: invitationId,
              from: 'pending',
              to: 'expired',
              terminalReason: 'resend',
            })
            if (!invalidated.ok) throw new Error('invitation resend transition failed')
          }

          await payload.update({
            collection: 'invitations',
            id: invitationId,
            data: {
              email,
              authorizedRoleIds: nextRoles,
              expiresAt: expiresAt.toISOString(),
              userId: provisionUserId || null,
              activeUserId: provisionUserId || null,
              // inviteLink is create-only (field access); id in URL is unchanged on resend.
              ...invitee,
            },
            overrideAccess: true,
            depth: 0,
          })

          return {
            invitationId,
            expiresAt,
            token,
            mode: 'resend' as const,
            provisionUserId,
          }
        }

        // Issuing an invitation never creates a user row. Any existing row for this email blocks it.
        const existingUsers = await payload.find({
          collection: usersSlug,
          where: { email: { equals: email } },
          limit: 1,
          depth: 0,
          overrideAccess: true,
        })
        if (existingUsers.docs.length > 0) throw new Error('email already provisioned')

        const invitation = await payload.create({
          collection: 'invitations',
          data: {
            email,
            authorizedRoleIds: roleIds,
            version: 1,
            status: 'pending',
            expiresAt: expiresAt.toISOString(),
            terminalReason: null,
            // Persist only the route; the one-time token exists only in the email link query.
            inviteLink: inviteAcceptBase,
            ...invitee,
            ...(args.userData && Object.keys(args.userData).length > 0
              ? { userData: args.userData }
              : {}),
          },
          overrideAccess: true,
        })

        return {
          invitationId: String(invitation.id),
          expiresAt,
          token,
          mode: 'create' as const,
        }
      }
    )

    try {
      if (prepared.mode === 'resend') {
        await facade.replaceInviteVerification({
          invitationId: prepared.invitationId,
          userId: prepared.provisionUserId || args.userId,
          token: prepared.token,
          expiresAt: prepared.expiresAt,
          email,
        })
        const renewed = await transitionInvitation(host, {
          id: prepared.invitationId,
          from: 'expired',
          to: 'pending',
        })
        if (!renewed.ok) throw new Error('invitation resend transition failed')
      } else {
        await facade.createInviteVerification({
          invitationId: prepared.invitationId,
          userId: prepared.provisionUserId || args.userId,
          token: prepared.token,
          expiresAt: prepared.expiresAt,
          email,
        })
      }
    } catch (err) {
      if (prepared.mode === 'create') {
        await transitionInvitation(host, {
          id: prepared.invitationId,
          from: 'pending',
          to: 'superseded',
          terminalReason: 'send-failure',
        })
      }
      throw err
    }

    return prepared
  })
  const inviteLink = new URL(adminAbsoluteUrl(host.baseURL, host.adminRoute, '/invite/accept'))
  inviteLink.searchParams.set('token', prepared.token)
  const inviteUrl = inviteLink.href

  let emailSent = false
  if (args.sendEmail !== false) {
    try {
      await host.sendInviteEmail({
        to: email,
        inviteUrl,
        expiresAt: prepared.expiresAt,
      })
      emailSent = true
    } catch {
      // Mail failed. The caller learns it through `emailSent` and never receives a link it did not ask for.
    }
  }

  return {
    invitationId: prepared.invitationId,
    expiresAt: prepared.expiresAt,
    inviteUrl,
    emailSent,
  }
}
