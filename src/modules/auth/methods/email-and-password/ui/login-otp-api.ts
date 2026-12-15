import { HttpJsonError, postAuthJson } from '../../../../../shared/http/json-fetch'
import { ACCESS_SUITE_AUTH_ROUTES } from '../../../../../shared/paths/auth-routes'

export async function sendLoginOtp() {
  try {
    await postAuthJson(ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send, {})
    return { ok: true } as const
  } catch (error) {
    if (!(error instanceof HttpJsonError)) return { ok: false } as const
    return {
      ok: false,
      reason:
        error.code === 'INVALID_TWO_FACTOR_COOKIE'
          ? 'challengeEnded'
          : error.status === 429
            ? 'sendLimited'
            : undefined,
      retryAfter: error.retryAfterSeconds,
    } as const
  }
}

export async function verifyLoginOtp(code: string) {
  try {
    await postAuthJson(ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.verify, { code })
    return 'verified'
  } catch (error) {
    if (error instanceof HttpJsonError) {
      if (error.code === 'INVALID_TWO_FACTOR_COOKIE') return 'challengeEnded'
      if (error.status === 429) return 'verifyLimited'
      if (error.code === 'OTP_HAS_EXPIRED') return 'expired'
      if (error.code === 'INVALID_CODE') return 'invalid'
    }
    return 'rejected'
  }
}
