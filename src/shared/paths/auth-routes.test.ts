import { describe, expect, test } from 'bun:test'
import { ACCESS_SUITE_AUTH_ROUTES, buildAccessSuiteAuthAllowlistRoutes } from './auth-routes'

describe('ACCESS_SUITE_AUTH_ROUTES', () => {
  test('login OTP paths live under email-and-password', () => {
    expect(ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send).toBe(
      '/email-and-password/login-otp/send'
    )
  })
})

describe('buildAccessSuiteAuthAllowlistRoutes', () => {
  test('always allows password recovery and setup, while OTP remains configurable', () => {
    const routes = buildAccessSuiteAuthAllowlistRoutes({ emailAndPassword: true, loginOtp: false })
    expect(
      routes.some((route) => route.path === ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.resetPassword)
    ).toBe(true)
    expect(
      routes.some((route) => route.path === ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.setPassword)
    ).toBe(true)
    expect(
      routes.some((route) => route.path === ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send)
    ).toBe(false)
  })
})
