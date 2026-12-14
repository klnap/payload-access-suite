/**
 * Last `x-forwarded-for` entry, trimmed and capped at 64 characters.
 *
 * Correct only when the platform overwrites `x-forwarded-for` and appends the client address
 * last. If the client can set or append the header, the last entry is forgeable. Hosts must pick
 * this deliberately and return the result from `accessSuite({ rateLimit: { sourceAddress } })`.
 */
export function lastForwardedHop(headers: Headers | Record<string, string>): string | undefined {
  const h = headers instanceof Headers ? headers : new Headers(headers)
  const ip = h.get('x-forwarded-for')?.split(',').at(-1)?.trim()
  return ip ? ip.slice(0, 64) : undefined
}
