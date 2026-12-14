import { adminAbsoluteUrl } from '../shared/paths/admin-absolute-url'
import { normalizeAuthPathname } from './security/http-allowlist'

/** Admin-login error distinctions emitted by Better Auth integration. */
export type LoginAuthErrorCode = 'access_denied'

const ACCESS_DENIED_ERRORS = new Set(['signup_disabled'])

export function adminLoginUrl(args: { baseURL: string; adminRoute: string }): string {
  return adminAbsoluteUrl(args.baseURL, args.adminRoute, '/login')
}

export function resolveLoginAuthError(args: {
  betterAuthError?: string | null
  /** `authError` query param on admin login (explicit access rejection). */
  queryAuthError?: string | null
}): LoginAuthErrorCode | null {
  const query = args.queryAuthError
  if (query === 'access_denied' || query === 'sign_in_denied') return 'access_denied'

  const code = args.betterAuthError?.toLowerCase()
  if (code && ACCESS_DENIED_ERRORS.has(code)) return 'access_denied'
  return null
}

/** Redirect GET `{basePath}/error` to admin login with preserved query params. */
export function buildLoginRedirectForAuthError(args: {
  requestUrl: string
  basePath: string
  baseURL: string
  adminRoute: string
}): Response | null {
  const path = normalizeAuthPathname(args.requestUrl, args.basePath)
  if (path !== '/error') return null

  const incoming = new URL(args.requestUrl)
  const loginUrl = new URL(adminLoginUrl(args))

  const error = incoming.searchParams.get('error')
  if (error) loginUrl.searchParams.set('error', error)

  const redirect = incoming.searchParams.get('redirect') ?? incoming.searchParams.get('callbackURL')
  if (redirect) loginUrl.searchParams.set('redirect', redirect)

  return Response.redirect(loginUrl.toString(), 302)
}
