import { describe, expect, it } from 'bun:test'
import { ACCESS_SUITE_AUTH_API_BASE_PATH } from '../shared/paths/auth-api-path'
import {
  adminLoginUrl,
  buildLoginRedirectForAuthError,
  resolveLoginAuthError,
} from './auth-login-errors'

describe('resolveLoginAuthError', () => {
  it('maps signup_disabled to access_denied', () => {
    expect(resolveLoginAuthError({ betterAuthError: 'signup_disabled' })).toBe('access_denied')
  })

  it('returns null for unknown Better Auth and query errors', () => {
    expect(resolveLoginAuthError({ betterAuthError: 'redirect_uri_mismatch' })).toBeNull()
    expect(resolveLoginAuthError({ queryAuthError: 'invite_email_mismatch' })).toBeNull()
  })

  it('maps explicit access-denied params to access_denied', () => {
    expect(resolveLoginAuthError({ queryAuthError: 'access_denied' })).toBe('access_denied')
    expect(resolveLoginAuthError({ queryAuthError: 'sign_in_denied' })).toBe('access_denied')
  })

  it('returns null when no error params', () => {
    expect(resolveLoginAuthError({})).toBeNull()
  })
})

describe('buildLoginRedirectForAuthError', () => {
  it('redirects BA error page to admin login preserving error code', () => {
    const res = buildLoginRedirectForAuthError({
      requestUrl: `http://localhost:4000${ACCESS_SUITE_AUTH_API_BASE_PATH}/error?error=signup_disabled`,
      basePath: ACCESS_SUITE_AUTH_API_BASE_PATH,
      baseURL: 'http://localhost:4000',
      adminRoute: '/admin',
    })
    expect(res?.status).toBe(302)
    expect(res?.headers.get('location')).toBe(
      'http://localhost:4000/admin/login?error=signup_disabled'
    )
  })
})

describe('adminLoginUrl', () => {
  it('joins baseURL and admin route', () => {
    expect(adminLoginUrl({ baseURL: 'http://localhost:4000/', adminRoute: '/admin' })).toBe(
      'http://localhost:4000/admin/login'
    )
  })
})
