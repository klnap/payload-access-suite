import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'

/** Credential sign-in paths. Same set Better Auth `twoFactor()` checks. */
const CREDENTIAL_SIGN_IN_PATHS = new Set([
  '/sign-in/email',
  '/sign-in/username',
  '/sign-in/phone-number',
])

export function isCredentialSignInPath(path: string): boolean {
  return CREDENTIAL_SIGN_IN_PATHS.has(path)
}

/**
 * Paths that may legitimately start a session without a password step: the second factor itself, and
 * Better Auth re-issuing the cookie of a user who is already signed in (cookie refresh, and a password
 * change that revokes the user's other sessions and keeps this one).
 */
const SESSION_EXIT_PATHS = new Set([
  '/two-factor/verify-otp',
  '/two-factor/verify-totp',
  '/two-factor/verify-backup-code',
  '/get-session',
  '/change-password',
])

export function isOtherSessionIssuingPath(path: string): boolean {
  return !isCredentialSignInPath(path) && !SESSION_EXIT_PATHS.has(path)
}

type SignInCtx = {
  context: {
    newSession?: {
      session: { token: string; [key: string]: unknown }
      user: { id: string; twoFactorEnabled?: boolean }
    } | null
    internalAdapter: {
      updateUser: (userId: string, data: { twoFactorEnabled: boolean }) => Promise<unknown>
      deleteSession: (token: string) => Promise<unknown>
    }
    setNewSession: (session: unknown) => void
  }
}

/**
 * Turns every password sign-in into a two-factor sign-in. Persists `twoFactorEnabled` and swaps the
 * in-flight session user, so Better Auth's own `twoFactor()` after-hook issues the email OTP challenge.
 * Users already flagged are left alone.
 */
export async function requireTwoFactorOnNewSession(ctx: SignInCtx): Promise<void> {
  const data = ctx.context.newSession
  if (!data || data.user.twoFactorEnabled) return
  let user: unknown
  try {
    user = await ctx.context.internalAdapter.updateUser(data.user.id, {
      twoFactorEnabled: true,
    })
  } catch (error) {
    // Fail closed: the session from the password step must not survive a failed challenge setup.
    await ctx.context.internalAdapter.deleteSession(data.session.token)
    throw error
  }
  ctx.context.setNewSession({ session: data.session, user })
}

/**
 * Invariant instead of a path list: no endpoint other than a credential sign-in or the second factor
 * may leave a new session behind. If one does (a plugin or option added later), drop it and refuse.
 */
export async function refuseUnchallengedSession(ctx: SignInCtx): Promise<void> {
  const data = ctx.context.newSession
  if (!data) return
  await ctx.context.internalAdapter.deleteSession(data.session.token)
  ctx.context.setNewSession(null)
  throw APIError.from('FORBIDDEN', {
    code: 'SESSION_REQUIRES_CHALLENGE',
    message: 'Sign in with your password and one-time code',
  })
}

/**
 * Must be registered before `twoFactor()` in `plugins`: after-hooks run in plugin order and
 * Better Auth's two-factor hook reads `ctx.context.newSession` set here.
 */
export function createLoginOtpEnforcement(): BetterAuthPlugin {
  return {
    id: 'payload-access-suite-login-otp-enforcement',
    hooks: {
      after: [
        {
          matcher(context) {
            return isCredentialSignInPath(context.path ?? '')
          },
          handler: createAuthMiddleware(async (ctx) => {
            await requireTwoFactorOnNewSession(ctx as unknown as SignInCtx)
          }),
        },
        {
          matcher(context) {
            return isOtherSessionIssuingPath(context.path ?? '')
          },
          handler: createAuthMiddleware(async (ctx) => {
            await refuseUnchallengedSession(ctx as unknown as SignInCtx)
          }),
        },
      ],
    },
  }
}
