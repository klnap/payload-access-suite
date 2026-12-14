import type { BetterAuthOptions } from 'better-auth'

type BetterAuthCookieMap = NonNullable<NonNullable<BetterAuthOptions['advanced']>['cookies']>

/** Session mount cookie keys — unprefixed names (no vendor prefix in the browser). */
/** Pending login OTP challenge (Better Auth two-factor plugin). */
const TWO_FACTOR_COOKIE_NAME = 'two_factor'

const UNPREFIXED_COOKIE_KEYS = [
  'session_token',
  'session_data',
  'dont_remember',
  'account_data',
  TWO_FACTOR_COOKIE_NAME,
  'trust_device',
] as const

/** True when `two_factor` is present — password OK but session not established yet. */
export function requestHasPendingLoginOtpCookie(cookieHeader: string | null | undefined): boolean {
  if (!cookieHeader) return false
  const names = new Set([TWO_FACTOR_COOKIE_NAME, `__Secure-${TWO_FACTOR_COOKIE_NAME}`])
  return cookieHeader.split(';').some((part) => {
    const separator = part.indexOf('=')
    return separator !== -1 && names.has(part.slice(0, separator).trim())
  })
}

/** `advanced.cookies` entries — host may override per-key via `betterAuthOptions.advanced.cookies` (internal option bag). */
export function unprefixedSessionCookies(hostCookies?: BetterAuthCookieMap): BetterAuthCookieMap {
  const defaults = Object.fromEntries(
    UNPREFIXED_COOKIE_KEYS.map((key) => [key, { name: key }])
  ) as BetterAuthCookieMap

  return { ...defaults, ...hostCookies }
}
