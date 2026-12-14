import { ACCESS_SUITE_AUTH_API_BASE_PATH } from '../../shared/paths/auth-api-path'
import { buildAccessSuiteAuthAllowlistRoutes } from '../../shared/paths/auth-routes'
import { isInternalBetterAuthForward } from '../auth-request-forward'
import type { AuthHttpMethod, AuthRouteRule } from './types'

export type AuthMethodFlags = {
  emailAndPassword: boolean
  loginOtp: boolean
}

const ALL_AUTH_METHODS_ENABLED: AuthMethodFlags = {
  emailAndPassword: true,
  loginOtp: true,
}

function toAllowSet(routes: readonly AuthRouteRule[]): Set<string> {
  return new Set(routes.map((rule) => `${rule.method}:${rule.path}`))
}

/**
 * Exact METHOD + pathname allowlist (v1).
 * BA disabledPaths is path-only — package wrapper enforces method too.
 */
export function createAllowlistGate(flags: AuthMethodFlags = ALL_AUTH_METHODS_ENABLED) {
  const allowed = toAllowSet(buildAccessSuiteAuthAllowlistRoutes(flags))
  return (request: Request, basePath = ACCESS_SUITE_AUTH_API_BASE_PATH): Response | null => {
    const path = normalizeAuthPathname(request.url, basePath)
    const m = request.method.toUpperCase() as AuthHttpMethod
    if (m !== 'GET' && m !== 'POST') {
      return new Response('Not Found', { status: 404 })
    }
    if (!allowed.has(`${m}:${path}`)) {
      return new Response('Not Found', { status: 404 })
    }
    if (
      (path === '/two-factor/send-otp' || path === '/two-factor/verify-otp') &&
      !isInternalBetterAuthForward(request)
    ) {
      return new Response('Not Found', { status: 404 })
    }
    return null
  }
}

/** Normalize like BA 1.7.6 normalizePathname — strip basePath + trailing slash */
export function normalizeAuthPathname(requestUrl: string, basePath: string): string {
  let pathname: string
  try {
    pathname = new URL(requestUrl).pathname.replace(/\/+$/, '') || '/'
  } catch {
    return '/'
  }
  const normalizedBasePath = basePath.replace(/\/+$/, '')
  if (normalizedBasePath === '') return pathname
  if (pathname === normalizedBasePath) return '/'
  if (pathname.startsWith(`${normalizedBasePath}/`)) {
    return pathname.slice(normalizedBasePath.length).replace(/\/+$/, '') || '/'
  }
  return pathname
}
