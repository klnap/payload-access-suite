export type PasswordResetFailure =
  | 'invalid-token'
  | 'password-policy'
  | 'password-too-long'
  | 'rate-limit'
  | 'unexpected'

const PASSWORD_POLICY_CODES = new Set([
  'INVALID_BODY',
  'INVALID_PASSWORD',
  'VALIDATION_ERROR',
  'PASSWORD_TOO_SHORT',
])

const RATE_LIMIT_CODES = new Set(['RATE_LIMITED', 'TOO_MANY_REQUESTS'])

export function classifyPasswordResetFailure(code: string | undefined): PasswordResetFailure {
  if (code === 'INVALID_TOKEN') return 'invalid-token'
  if (code === 'PASSWORD_TOO_LONG') return 'password-too-long'
  if (code && PASSWORD_POLICY_CODES.has(code)) return 'password-policy'
  if (code && RATE_LIMIT_CODES.has(code)) return 'rate-limit'
  return 'unexpected'
}
