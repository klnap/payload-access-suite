import { describe, expect, test } from 'bun:test'
import { LOGIN_OTP_LENGTH, resolveLoginOtp, resolveLoginOtpFromOptions } from './login-otp.config'

describe('login OTP configuration', () => {
  test('defaults to disabled and uses a fixed six-digit code', () => {
    expect(resolveLoginOtpFromOptions({})).toEqual({ enabled: false })
    expect(resolveLoginOtp()).toEqual({ enabled: false })
    expect(resolveLoginOtp(true)).toEqual({ enabled: true })
    expect(resolveLoginOtp(false)).toEqual({ enabled: false })
    expect(LOGIN_OTP_LENGTH).toBe(6)
  })

  test('rejects object-shaped OTP configuration', () => {
    expect(() => resolveLoginOtp({ length: 8 } as never)).toThrow(/otp must be a boolean/)
  })
})
