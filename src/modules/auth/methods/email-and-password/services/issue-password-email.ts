import { generateId } from '@better-auth/core/utils/id'
import { runWithInternalOperation } from '../../../../../payload/context/operation-als'
import { invalidatePasswordEmailTokens } from './invalidate-password-email-tokens'
import { passwordTokenLink } from './password-email-user'

type AuthContext = {
  internalAdapter: {
    findAccounts: (userId: string) => Promise<Array<{ providerId?: string }>>
    createVerificationValue: (args: {
      value: string
      identifier: string
      expiresAt: Date
    }) => Promise<unknown>
  }
  adapter: {
    findMany: (args: {
      model: string
      where: Array<{ field: string; value: string }>
    }) => Promise<Array<{ id?: string; identifier?: string }>>
    delete: (args: {
      model: string
      where: Array<{ field: string; value: string }>
    }) => Promise<unknown>
  }
  options: {
    emailAndPassword?: {
      resetPasswordTokenExpiresIn?: number
    }
  }
}

export type AuthLike = {
  $context: Promise<AuthContext>
}

const DEFAULT_TOKEN_EXPIRES_IN_SEC = 3600

/**
 * Issue the one live single-use token of a password email, then hand the link to the sender. Any earlier token
 * of the same kind for the user is invalidated first (prevents inbox/old-link takeover races). The caller has
 * already authorized the target and checked the credential state that decides which kind applies.
 */
export async function issuePasswordEmailToken(args: {
  auth: AuthLike
  userId: string
  /** The verification identifier prefix; it also names the token kind. */
  prefix: 'reset-password:' | 'set-password:'
  operation: 'GENERIC_RESET' | 'SET_PASSWORD_EMAIL'
  redirect: string
  send: (message: { url: string; expiresAt: Date }) => Promise<void>
}): Promise<void> {
  await runWithInternalOperation({ kind: args.operation, userId: args.userId }, async () => {
    const ctx = await args.auth.$context
    const tokenExpiresIn =
      ctx.options.emailAndPassword?.resetPasswordTokenExpiresIn ?? DEFAULT_TOKEN_EXPIRES_IN_SEC
    const expiresAt = new Date(Date.now() + tokenExpiresIn * 1000)
    const verificationToken = generateId(24)

    await invalidatePasswordEmailTokens(ctx.adapter, args.userId, args.prefix)

    await ctx.internalAdapter.createVerificationValue({
      value: args.userId,
      identifier: `${args.prefix}${verificationToken}`,
      expiresAt,
    })

    await args.send({ url: passwordTokenLink(args.redirect, verificationToken), expiresAt })
  })
}
