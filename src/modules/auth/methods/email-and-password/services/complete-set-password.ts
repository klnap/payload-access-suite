import type { AuthUsersFacade } from '../../../../../better-auth/auth-users'
import {
  isStrongPassword,
  passwordPolicyMessage,
} from '../../../../../core/identity/password-policy'
import { runWithInternalOperation } from '../../../../../payload/context/operation-als'
import type { HostRuntimeDeps } from '../../../../../plugin/runtime/types'
import { userHasCredentialAccount } from './password-email-user'

type SetPasswordFn = (args: { userId: string; password: string }) => Promise<{ status: true }>

type AuthContext = {
  internalAdapter: {
    findVerificationValue: (
      identifier: string
    ) => Promise<{ value: string; expiresAt?: Date | string } | null>
    consumeVerificationValue: (
      identifier: string
    ) => Promise<{ value: string; expiresAt?: Date | string } | null>
    findAccounts: (userId: string) => Promise<Array<{ providerId?: string }>>
  }
}

type AuthLike = {
  $context: Promise<AuthContext>
}

function verificationExpired(expiresAt: Date | string | undefined): boolean {
  if (!expiresAt) return false
  const ms = expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime()
  return Number.isFinite(ms) && ms < Date.now()
}

export function createCompleteSetPassword(
  host: HostRuntimeDeps,
  facade: AuthUsersFacade,
  auth: AuthLike,
  setPassword: SetPasswordFn
) {
  return async function completeSetPassword(args: { token: string; password: string }) {
    const token = args.token.trim()
    if (!token) throw new Error('invalid token')

    const identifier = `set-password:${token}`
    const ctx = await auth.$context
    // Peek first: a rejected request must not burn the one-time token.
    const peek = await ctx.internalAdapter.findVerificationValue(identifier)
    if (!peek?.value) throw new Error('invalid token')
    if (verificationExpired(peek.expiresAt)) throw new Error('invalid token')

    const userId = String(peek.value)
    if (await userHasCredentialAccount(facade, auth, userId)) {
      throw new Error('credential already exists')
    }
    // Validate before consuming the one-time token (hashed identifier in DB).
    if (!isStrongPassword(args.password)) {
      throw new Error(passwordPolicyMessage())
    }

    await runWithInternalOperation({ kind: 'SET_PASSWORD_EMAIL', userId }, async () => {
      // Atomic single use: Better Auth deletes the row and returns it to exactly one caller.
      // Concurrent redemptions of the same token lose here and never reach the credential write.
      const consumed = await ctx.internalAdapter.consumeVerificationValue(identifier)
      if (!consumed?.value || String(consumed.value) !== userId) {
        throw new Error('invalid token')
      }
      await setPassword({ userId, password: args.password })
    })

    host.onAudit?.({
      type: 'set_password_completed',
      userId,
      actor: null,
    })

    return { status: true }
  }
}
