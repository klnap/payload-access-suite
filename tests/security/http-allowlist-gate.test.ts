import { describe, expect, test } from 'bun:test'
import { createAllowlistGate } from '../../src/better-auth/security/http-allowlist'
import { ACCESS_SUITE_AUTH_API_BASE_PATH } from '../../src/shared/paths/auth-api-path'
import { ACCESS_SUITE_AUTH_ROUTES, AUTH_ROUTE_RULES_ALL } from '../../src/shared/paths/auth-routes'

/** True when the production gate lets the request through. */
function isAuthRouteAllowed(method: string, path: string): boolean {
  return (
    createAllowlistGate()(
      new Request(`http://x${ACCESS_SUITE_AUTH_API_BASE_PATH}${path}`, { method })
    ) === null
  )
}

describe('Gate E — HTTP allowlist', () => {
  test('METHOD+PATH exact — GET /sign-in/email denied', () => {
    expect(isAuthRouteAllowed('GET', '/sign-in/email')).toBe(false)
  })

  test('allowlist has no wildcard paths', () => {
    for (const r of AUTH_ROUTE_RULES_ALL) {
      expect(r.path.includes('*')).toBe(false)
      expect(r.path.startsWith('/')).toBe(true)
    }
  })

  test('invite accept only POST', () => {
    expect(isAuthRouteAllowed('POST', ACCESS_SUITE_AUTH_ROUTES.invitations.accept)).toBe(true)
    expect(isAuthRouteAllowed('GET', ACCESS_SUITE_AUTH_ROUTES.invitations.accept)).toBe(false)
  })
})
