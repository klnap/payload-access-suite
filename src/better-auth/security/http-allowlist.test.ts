import { describe, expect, test } from 'bun:test'
import { ACCESS_SUITE_AUTH_API_BASE_PATH } from '../../shared/paths/auth-api-path'
import { ACCESS_SUITE_AUTH_ROUTES } from '../../shared/paths/auth-routes'
import { type AuthMethodFlags, createAllowlistGate, normalizeAuthPathname } from './http-allowlist'

/** True when the production gate lets the request through. */
function isAuthRouteAllowed(method: string, path: string, flags?: AuthMethodFlags): boolean {
  return (
    createAllowlistGate(flags)(
      new Request(`http://x${ACCESS_SUITE_AUTH_API_BASE_PATH}${path}`, { method })
    ) === null
  )
}

describe('http allowlist', () => {
  test('allows POST /sign-in/email', () => {
    expect(isAuthRouteAllowed('POST', '/sign-in/email')).toBe(true)
  })

  test('allows POST login OTP send and verify when login OTP enabled', () => {
    const flags = { emailAndPassword: true, loginOtp: true }
    expect(
      isAuthRouteAllowed('POST', ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send, flags)
    ).toBe(true)
    expect(
      isAuthRouteAllowed('POST', ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.verify, flags)
    ).toBe(true)
  })

  test('keeps Better Auth OTP primitives private behind Access Suite wrapper endpoints', () => {
    const flags = { emailAndPassword: true, loginOtp: true }
    for (const path of ['/two-factor/send-otp', '/two-factor/verify-otp']) {
      expect(
        createAllowlistGate(flags)(
          new Request(`http://x${ACCESS_SUITE_AUTH_API_BASE_PATH}${path}`, { method: 'POST' })
        )?.status
      ).toBe(404)
    }
    expect(isAuthRouteAllowed('POST', '/two-factor/verify-otp', flags)).toBe(false)
  })

  test('denies two-factor management routes (enable, disable, TOTP, backup codes)', () => {
    const flags = { emailAndPassword: true, loginOtp: true }
    for (const path of [
      '/two-factor/enable',
      '/two-factor/disable',
      '/two-factor/generate-backup-codes',
      '/two-factor/verify-totp',
      '/two-factor/verify-backup-code',
      '/two-factor/get-totp-uri',
      '/sign-in/username',
      '/sign-in/phone-number',
    ]) {
      expect(isAuthRouteAllowed('POST', path, flags)).toBe(false)
    }
  })

  test('denies GET /sign-in/email', () => {
    expect(isAuthRouteAllowed('GET', '/sign-in/email')).toBe(false)
  })

  test('normalize strips basePath', () => {
    expect(
      normalizeAuthPathname(
        `http://x${ACCESS_SUITE_AUTH_API_BASE_PATH}/sign-in/email`,
        ACCESS_SUITE_AUTH_API_BASE_PATH
      )
    ).toBe('/sign-in/email')
  })

  test('gate 404s unknown', () => {
    const res = createAllowlistGate()(
      new Request(`http://x${ACCESS_SUITE_AUTH_API_BASE_PATH}/evil`, { method: 'POST' })
    )
    expect(res?.status).toBe(404)
  })

  test('denies social sign-in and OAuth callback routes', () => {
    expect(isAuthRouteAllowed('POST', '/sign-in/social')).toBe(false)
    expect(isAuthRouteAllowed('GET', '/callback/google')).toBe(false)
    expect(isAuthRouteAllowed('GET', '/google/callback')).toBe(false)
  })

  test('gate null on allow', () => {
    const res = createAllowlistGate()(
      new Request(`http://x${ACCESS_SUITE_AUTH_API_BASE_PATH}/sign-in/email`, { method: 'POST' })
    )
    expect(res).toBeNull()
  })

  test('denies Better Auth public request-password-reset route', () => {
    expect(
      isAuthRouteAllowed('POST', '/request-password-reset', {
        emailAndPassword: true,
        loginOtp: false,
      })
    ).toBe(false)
  })

  test('keeps recovery and password setup routes available', () => {
    expect(
      isAuthRouteAllowed('POST', ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.setPassword, {
        emailAndPassword: true,
        loginOtp: false,
      })
    ).toBe(true)
    expect(
      isAuthRouteAllowed('POST', '/sign-in/email', {
        emailAndPassword: true,
        loginOtp: false,
      })
    ).toBe(true)
    expect(
      isAuthRouteAllowed('POST', '/reset-password', {
        emailAndPassword: true,
        loginOtp: false,
      })
    ).toBe(true)
    expect(
      isAuthRouteAllowed('POST', ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.resetPassword, {
        emailAndPassword: true,
        loginOtp: false,
      })
    ).toBe(true)
  })
})

test('allows set-password with the required email and password method', () => {
  expect(
    isAuthRouteAllowed('POST', ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.setPassword, {
      emailAndPassword: false,
      loginOtp: false,
    })
  ).toBe(true)
})
