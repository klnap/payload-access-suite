import type { Payload } from 'payload'
import { readAccessSuiteCustom } from '../../../../payload/metadata/access-suite-custom'

export type ResolvedLoginCustom = {
  emailAndPassword: true
  loginOtp: boolean
  forgotRoute?: string
}

/** Login OTP flag from Access Suite metadata and the native Payload forgot-password route. */
export function resolveLoginCustomFromConfig(
  config: Pick<Payload['config'], 'admin' | 'custom'>
): ResolvedLoginCustom {
  const custom = readAccessSuiteCustom(config.custom)?.login

  /** Set by Access Suite plugin from `auth.emailAndPassword.otp`. */
  const loginOtp = custom?.loginOtp === true
  const forgotRoute = config.admin?.routes?.forgot

  return {
    emailAndPassword: true,
    loginOtp,
    forgotRoute,
  }
}
