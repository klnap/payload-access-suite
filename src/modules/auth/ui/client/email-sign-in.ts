'use client'

import { getAuthClient } from './auth-client'

/** Better Auth email sign-in. `two-factor` means the password was accepted and a login OTP challenge was issued. */
export async function requestEmailSignIn(args: {
  email: string
  password: string
  loginOtp: boolean
  redirectTo: string
}): Promise<'ok' | 'two-factor' | 'error' | 'limited' | 'failed'> {
  try {
    const { data, error } = await getAuthClient().signIn.email({
      email: args.email,
      password: args.password,
      // callbackURL makes BA return `redirect` + `url`; the client redirect plugin navigates before any OTP UI.
      ...(args.loginOtp ? undefined : { callbackURL: args.redirectTo }),
    })
    if (error) {
      if (error.status === 429) return 'limited'
      return error.status >= 500 ? 'failed' : 'error'
    }
    const twoFactor =
      data &&
      typeof data === 'object' &&
      'twoFactorRedirect' in data &&
      data.twoFactorRedirect === true
    return twoFactor ? 'two-factor' : 'ok'
  } catch {
    return 'failed'
  }
}
