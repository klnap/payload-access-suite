import type { AuthHttpMethod, AuthRouteRule } from '../../better-auth/security/types'

/**
 * Access Suite auth HTTP paths (relative to `ACCESS_SUITE_AUTH_API_BASE_PATH`).
 *
 * - `emailAndPassword` / `invitations` — public Access Suite surface (prefer these in app code).
 * - `betterAuth` — Better Auth plugin paths (allowlist + forwards only; do not import in UI).
 */
export const ACCESS_SUITE_AUTH_ROUTES = {
  session: {
    signOut: '/sign-out',
    getSession: '/get-session',
    ok: '/ok',
    error: '/error',
  },
  invitations: {
    accept: '/invitations/accept',
  },
  emailAndPassword: {
    signIn: '/email-and-password/sign-in',
    resetPassword: '/email-and-password/reset-password',
    setPassword: '/email-and-password/set-password',
    loginOtp: {
      send: '/email-and-password/login-otp/send',
      verify: '/email-and-password/login-otp/verify',
    },
  },
  betterAuth: {
    signInEmail: '/sign-in/email',
    resetPassword: '/reset-password',
    setPassword: '/set-password',
    twoFactorSendOtp: '/two-factor/send-otp',
    twoFactorVerifyOtp: '/two-factor/verify-otp',
  },
} as const

const r = (method: AuthHttpMethod, path: string): AuthRouteRule => ({ method, path })

/** Routes exposed when all auth methods are enabled (superset for tests). */
export const AUTH_ROUTE_RULES_ALL: readonly AuthRouteRule[] = [
  r('GET', ACCESS_SUITE_AUTH_ROUTES.session.getSession),
  r('POST', ACCESS_SUITE_AUTH_ROUTES.session.getSession),
  r('POST', ACCESS_SUITE_AUTH_ROUTES.session.signOut),
  r('GET', ACCESS_SUITE_AUTH_ROUTES.session.ok),
  r('GET', ACCESS_SUITE_AUTH_ROUTES.session.error),
  r('POST', ACCESS_SUITE_AUTH_ROUTES.invitations.accept),
  r('POST', ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.signIn),
  r('POST', ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.resetPassword),
  r('POST', ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.setPassword),
  r('POST', ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send),
  r('POST', ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.verify),
  r('POST', ACCESS_SUITE_AUTH_ROUTES.betterAuth.signInEmail),
  r('POST', ACCESS_SUITE_AUTH_ROUTES.betterAuth.resetPassword),
  r('POST', ACCESS_SUITE_AUTH_ROUTES.betterAuth.setPassword),
  r('POST', ACCESS_SUITE_AUTH_ROUTES.betterAuth.twoFactorSendOtp),
  r('POST', ACCESS_SUITE_AUTH_ROUTES.betterAuth.twoFactorVerifyOtp),
]

export type AuthMethodAllowlistFlags = {
  emailAndPassword: boolean
  loginOtp: boolean
}

export function buildAccessSuiteAuthAllowlistRoutes(
  flags: AuthMethodAllowlistFlags
): readonly AuthRouteRule[] {
  const routes: AuthRouteRule[] = [
    r('GET', ACCESS_SUITE_AUTH_ROUTES.session.getSession),
    r('POST', ACCESS_SUITE_AUTH_ROUTES.session.getSession),
    r('POST', ACCESS_SUITE_AUTH_ROUTES.session.signOut),
    r('GET', ACCESS_SUITE_AUTH_ROUTES.session.ok),
    r('GET', ACCESS_SUITE_AUTH_ROUTES.session.error),
    r('POST', ACCESS_SUITE_AUTH_ROUTES.invitations.accept),
  ]

  if (flags.emailAndPassword) {
    routes.push(
      r('POST', ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.signIn),
      r('POST', ACCESS_SUITE_AUTH_ROUTES.betterAuth.signInEmail)
    )
  }

  routes.push(
    r('POST', ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.resetPassword),
    r('POST', ACCESS_SUITE_AUTH_ROUTES.betterAuth.resetPassword),
    r('POST', ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.setPassword),
    r('POST', ACCESS_SUITE_AUTH_ROUTES.betterAuth.setPassword)
  )

  if (flags.loginOtp) {
    routes.push(
      r('POST', ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send),
      r('POST', ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.verify),
      r('POST', ACCESS_SUITE_AUTH_ROUTES.betterAuth.twoFactorSendOtp),
      r('POST', ACCESS_SUITE_AUTH_ROUTES.betterAuth.twoFactorVerifyOtp)
    )
  }

  return routes
}
