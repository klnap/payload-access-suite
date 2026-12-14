import { parseUserAgent } from './parse-user-agent'
import type { SessionView } from './session-view'

export type RawAuthSession = {
  id: string
  token: string
  userId: string
  expiresAt: Date | string
  createdAt: Date | string
  updatedAt: Date | string
  ipAddress?: string | null
  userAgent?: string | null
}

/**
 * `null` for missing or unspecified addresses (`0.0.0.0`, `::`, any all-zero IPv4/IPv6 form).
 * Real addresses pass through unchanged; nothing is fabricated.
 */
function presentableIpAddress(value: string | null | undefined): string | null {
  const ip = value?.trim()
  if (!ip) return null
  const unspecifiedV4 = /^(::ffff:)?0\.0\.0\.0$/i
  const allZeroV6 = /^[0:]+$/
  if (unspecifiedV4.test(ip) || allZeroV6.test(ip)) return null
  return ip
}

function toIso(value: Date | string): string {
  const d = value instanceof Date ? value : new Date(value)
  return Number.isNaN(d.getTime()) ? '' : d.toISOString()
}

export function presentSessions(
  rows: RawAuthSession[],
  currentSessionToken: string | null
): SessionView[] {
  const now = Date.now()
  const mapped = rows
    .filter((row) => {
      const exp = new Date(row.expiresAt).getTime()
      return Number.isFinite(exp) && exp > now
    })
    .map((row) => {
      const parsed = parseUserAgent(row.userAgent)
      return {
        id: row.id,
        expiresAt: toIso(row.expiresAt),
        createdAt: toIso(row.createdAt),
        updatedAt: toIso(row.updatedAt),
        ipAddress: presentableIpAddress(row.ipAddress),
        userAgent: row.userAgent ?? null,
        deviceLabel: parsed.deviceLabel,
        browserLabel: parsed.browserLabel,
        osLabel: parsed.osLabel,
        isCurrent: currentSessionToken != null && row.token === currentSessionToken,
      }
    })
  return mapped.sort((a, b) => {
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1
    return b.updatedAt.localeCompare(a.updatedAt)
  })
}
