import { postAuthJson } from '../../../../../shared/http/json-fetch'
import { ACCESS_SUITE_AUTH_ROUTES } from '../../../../../shared/paths/auth-routes'

export async function sendLoginOtp(): Promise<boolean> {
  try {
    await postAuthJson(ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send, {})
    return true
  } catch {
    return false
  }
}

export async function verifyLoginOtp(code: string): Promise<boolean> {
  try {
    await postAuthJson(ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.verify, { code })
    return true
  } catch {
    return false
  }
}
