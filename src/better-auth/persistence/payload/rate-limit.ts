import { createHash } from 'node:crypto'
import { lt, sql } from 'drizzle-orm'
import type { Payload } from 'payload'
import { payloadDrizzle, payloadTable } from '../../../database/postgres/drizzle-access'
import { RATE_LIMIT_SLUG } from './auth-store-collections'

/** Buckets older than this are removed; the longest window Access Suite uses is one hour. */
const RETENTION_MS = 24 * 60 * 60 * 1000

export type RateLimitResult = {
  allowed: boolean
  /** Seconds until the window frees up; null while requests are allowed. */
  retryAfter: number | null
}

export type ConsumeRateLimit = (args: {
  key: string
  limit: number
  windowMs: number
}) => Promise<RateLimitResult>

const clockMs = sql<string>`(extract(epoch FROM clock_timestamp()) * 1000)::bigint`

/**
 * Fixed-window limiter shared by every instance. One atomic upsert per call on the database clock, so
 * concurrent requests on any instance cannot exceed `limit`. Keys are SHA-256 hashed: no email address
 * or IP is stored in plaintext. `lastRequest` holds the window start.
 */
export function createConsumeRateLimit(payload: Payload): ConsumeRateLimit {
  return async function consumeRateLimit({ key, limit, windowMs }) {
    const table = payloadTable(payload, RATE_LIMIT_SLUG)
    const db = payloadDrizzle(payload)
    const window = Math.max(1, Math.floor(windowMs))
    const bucket = createHash('sha256').update(key).digest('hex')
    const lastRequest = table.lastRequest as never
    const count = table.count as never
    const lastRequestColumn = (table.lastRequest as { name: string }).name
    const expired = sql`${lastRequest} <= excluded.${sql.identifier(lastRequestColumn)} - ${window}`

    let row: { count: string; lastRequest: string; now: string } | undefined
    try {
      ;[row] = await db
        .insert(table)
        .values({ key: bucket, count: 1, lastRequest: clockMs })
        .onConflictDoUpdate({
          target: table.key,
          set: {
            count: sql`CASE WHEN ${expired} THEN 1 ELSE ${count} + 1 END`,
            lastRequest: sql`CASE WHEN ${expired} THEN excluded.${sql.identifier(lastRequestColumn)} ELSE ${lastRequest} END`,
          },
        })
        .returning({ count, lastRequest, now: clockMs })
    } catch {
      // Fail closed without leaking SQL details to callers.
      throw new Error('rate limit unavailable')
    }

    // Occasional cleanup of stale buckets so key spraying cannot grow the table forever.
    if (Math.random() < 0.01) await pruneExpiredRateLimits(payload)

    const used = Number(row?.count ?? Number.POSITIVE_INFINITY)
    if (used <= limit) return { allowed: true, retryAfter: null }
    const windowEnd = Number(row?.lastRequest) + window
    const retryAfter = Math.max(1, Math.ceil((windowEnd - Number(row?.now)) / 1000))
    return { allowed: false, retryAfter }
  }
}

/** Reset one fixed-window bucket after the successful operation it was guarding. */
export function createResetRateLimit(payload: Payload): (key: string) => Promise<void> {
  return async (key) => {
    const table = payloadTable(payload, RATE_LIMIT_SLUG)
    const bucket = createHash('sha256').update(key).digest('hex')
    await payloadDrizzle(payload).delete(table).where(sql`${table.key} = ${bucket}`)
  }
}

/** Deletes buckets whose window started more than a day ago. */
export async function pruneExpiredRateLimits(payload: Payload): Promise<void> {
  const table = payloadTable(payload, RATE_LIMIT_SLUG)
  await payloadDrizzle(payload)
    .delete(table)
    .where(lt(table.lastRequest as never, sql`${clockMs} - ${RETENTION_MS}`))
}

/** Better Auth `rateLimit.customStorage`: its endpoint limits share the Access Suite table. */
export function createBetterAuthRateLimitStorage(
  consume: (args: { key: string; limit: number; windowMs: number }) => Promise<{
    allowed: boolean
    retryAfter?: number | null
  }>
) {
  return {
    consume: async (
      key: string,
      rule: { window: number; max: number }
    ): Promise<RateLimitResult> => {
      const result = await consume({
        key: `better-auth:${key}`,
        limit: rule.max,
        windowMs: rule.window * 1000,
      })
      return { allowed: result.allowed, retryAfter: result.retryAfter ?? null }
    },
  }
}
