import type { AccessSuiteConfig } from '../../../../../plugin/config/types'

export { LOGIN_OTP_EXPIRES_MINUTES } from '../../../../../better-auth/config/login-otp-policy'

export const LOGIN_OTP_LENGTH = 6
export const LOGIN_OTP_RESEND_SECONDS = 30

export type ResolvedLoginOtp = {
  enabled: boolean
}

export function resolveLoginOtp(input?: boolean): ResolvedLoginOtp {
  if (input !== undefined && typeof input !== 'boolean') {
    throw new Error('accessSuite: auth.emailAndPassword.otp must be a boolean')
  }
  return { enabled: input === true }
}

/** Resolves login OTP from `auth.emailAndPassword.otp`. */
export function resolveLoginOtpFromOptions(
  options: Pick<AccessSuiteConfig, 'auth'>
): ResolvedLoginOtp {
  return resolveLoginOtp(options.auth?.emailAndPassword?.otp)
}
