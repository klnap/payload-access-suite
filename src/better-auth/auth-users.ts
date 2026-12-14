import type { betterAuth } from 'better-auth'
import { runWithInternalOperation } from '../payload/context/operation-als'

export type BetterAuthInstance = ReturnType<typeof betterAuth>

/** Sole caller of internalAdapter for credential, verification and password operations — Auth Users Facade */
export function createAuthUsersFacade(auth: BetterAuthInstance) {
  return {
    async createInviteVerification(args: {
      invitationId: string
      userId?: string
      token: string
      expiresAt: Date
      email?: string
    }) {
      return runWithInternalOperation(
        {
          kind: 'INVITATION_ISSUE',
          model: 'invitations',
          targetId: args.invitationId,
          fields: ['verification'],
        },
        async () => {
          const ctx = await auth.$context
          const verification = {
            identifier: `invite:${args.token}`,
            value: args.userId || args.invitationId,
            expiresAt: args.expiresAt,
            invitationId: args.invitationId,
          } satisfies Parameters<typeof ctx.internalAdapter.createVerificationValue>[0] & {
            invitationId: string
          }
          return ctx.internalAdapter.createVerificationValue(verification)
        }
      )
    },

    /** Replace invite token in place — same invitationId, no new invitation row. */
    async replaceInviteVerification(args: {
      invitationId: string
      userId?: string
      token: string
      expiresAt: Date
      email?: string
    }) {
      return runWithInternalOperation(
        {
          kind: 'INVITATION_RESEND',
          model: 'invitations',
          targetId: args.invitationId,
          fields: ['verification'],
        },
        async () => {
          const ctx = await auth.$context
          // invitationId is UNIQUE — must clear old row before minting.
          // Delete by field (not id-loop): findMany can omit id / miss rows.
          try {
            await ctx.adapter.delete({
              model: 'verification',
              where: [{ field: 'invitationId', value: args.invitationId }],
            })
          } catch {
            // no row — ok
          }
          // Sweep leftovers if adapter delete-one left siblings.
          const leftover = (await ctx.adapter.findMany({
            model: 'verification',
            where: [{ field: 'invitationId', value: args.invitationId }],
          })) as Array<{ id?: string }>
          for (const row of leftover) {
            if (!row.id) continue
            await ctx.adapter.delete({
              model: 'verification',
              where: [{ field: 'id', value: row.id }],
            })
          }
          const verification = {
            identifier: `invite:${args.token}`,
            value: args.userId || args.invitationId,
            expiresAt: args.expiresAt,
            invitationId: args.invitationId,
          } satisfies Parameters<typeof ctx.internalAdapter.createVerificationValue>[0] & {
            invitationId: string
          }
          return ctx.internalAdapter.createVerificationValue(verification)
        }
      )
    },

    async consumeInviteVerification(args: {
      invitationId: string
      token: string
      userId?: string
    }) {
      return runWithInternalOperation(
        {
          kind: 'INVITATION_ACCEPT_PROVISION',
          model: 'invitations',
          targetId: args.invitationId,
          fields: ['verification'],
        },
        async () => {
          const ctx = await auth.$context
          const verification = await ctx.internalAdapter.consumeVerificationValue(
            `invite:${args.token}`
          )
          return Boolean(
            verification &&
              (verification.value === args.invitationId ||
                ('invitationId' in verification &&
                  verification.invitationId === args.invitationId) ||
                (args.userId && verification.value === args.userId))
          )
        }
      )
    },

    async findCredentialAccount(userId: string) {
      const ctx = await auth.$context
      return ctx.internalAdapter.findCredentialAccount(userId)
    },

    async hashPassword(password: string) {
      const ctx = await auth.$context
      return ctx.password.hash(password)
    },

    async verifyCredentialPassword(userId: string, password: string) {
      const ctx = await auth.$context
      const credential = await ctx.internalAdapter.findCredentialAccount(userId)
      if (!credential?.password) return false
      return ctx.password.verify({ hash: credential.password, password })
    },

    async createCredentialAccount(args: {
      userId: string
      passwordHash: string
      provisioningOperationId: string
    }) {
      return runWithInternalOperation(
        {
          kind: 'INVITATION_ACCEPT_PROVISION',
          model: 'invitations',
          targetId: args.userId,
          fields: ['credential'],
          userId: args.userId,
          provisioningOperationId: args.provisioningOperationId,
        },
        async () => {
          const ctx = await auth.$context
          return ctx.internalAdapter.createAccount({
            userId: args.userId,
            providerId: 'credential',
            accountId: args.userId,
            password: args.passwordHash,
          })
        }
      )
    },
  }
}

export type AuthUsersFacade = ReturnType<typeof createAuthUsersFacade>
