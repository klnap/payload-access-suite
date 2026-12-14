'use client'

import { toast } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import { requestEmailSignIn } from '../client/email-sign-in'

/**
 * Email sign-in then hard navigation to admin (same as LoginForm).
 * Returns false when sign-in failed or OTP is required.
 */
export async function signInWithEmailAndRedirect(args: {
  email: string
  password: string
  adminRoute: string
  /** The Admin's configured login route (`admin.routes.login`). */
  loginRoute: string
  redirectTo: string
  loginOtp?: boolean
  unauthorizedMessage: string
  twoFactorMessage: string
}): Promise<boolean> {
  const {
    email,
    password,
    adminRoute,
    loginRoute,
    redirectTo,
    loginOtp = false,
    unauthorizedMessage,
    twoFactorMessage,
  } = args

  const result = await requestEmailSignIn({ email, password, loginOtp, redirectTo })
  if (result === 'error') {
    toast.error(unauthorizedMessage)
    return false
  }
  if (result === 'two-factor') {
    const loginPath = formatAdminURL({
      adminRoute: adminRoute as `/${string}`,
      path: loginRoute as `/${string}`,
    })
    toast.error(twoFactorMessage)
    window.location.assign(`${loginPath}?redirect=${encodeURIComponent(redirectTo)}`)
    return false
  }
  window.location.assign(redirectTo)
  return true
}
