import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../../tests/helpers/rbac-int-payload'
import { extractPool, type PgPool } from '../../../../database/postgres/pg-host'
import {
  createBetterAuthRateLimitStorage,
  createConsumeRateLimit,
  pruneExpiredRateLimits,
} from '../rate-limit'

const LIMITS = 'pas-rate-limits' as never

describe.skipIf(!intDatabaseConfigured)('Payload-backed rate limit', () => {
  let handle: RbacIntHandle
  let pool: PgPool

  beforeAll(async () => {
    handle = await createRbacIntPayload()
    pool = extractPool(handle.payload)
  })

  afterAll(async () => {
    await handle?.destroy()
  })

  beforeEach(async () => {
    await handle.reset()
  })

  it('allows exactly `limit` requests under heavy concurrency', async () => {
    const consume = createConsumeRateLimit(handle.payload)
    const results = await Promise.all(
      Array.from({ length: 40 }, () =>
        consume({ key: 'pwd-email:burst@example.test', limit: 5, windowMs: 60_000 })
      )
    )
    expect(results.filter((r) => r.allowed)).toHaveLength(5)
  })

  it('reports no retry delay while allowed and a bounded delay once denied', async () => {
    const consume = createConsumeRateLimit(handle.payload)
    const args = { key: 'pwd-email:retry@example.test', limit: 1, windowMs: 30_000 }
    expect(await consume(args)).toEqual({ allowed: true, retryAfter: null })
    const denied = await consume(args)
    expect(denied.allowed).toBe(false)
    expect(denied.retryAfter).toBeGreaterThanOrEqual(1)
    expect(denied.retryAfter).toBeLessThanOrEqual(30)
  })

  it('opens a new window after the previous one expires', async () => {
    const consume = createConsumeRateLimit(handle.payload)
    const args = { key: 'pwd-email:window@example.test', limit: 1, windowMs: 300 }
    expect((await consume(args)).allowed).toBe(true)
    expect((await consume(args)).allowed).toBe(false)
    await Bun.sleep(450)
    expect((await consume(args)).allowed).toBe(true)
  })

  it('never stores the email address or IP in plaintext', async () => {
    const consume = createConsumeRateLimit(handle.payload)
    await consume({ key: 'pwd-email:victim@example.test', limit: 5, windowMs: 60_000 })
    await consume({ key: 'pwd-src:203.0.113.7', limit: 20, windowMs: 60_000 })
    const { rows } = await pool.query('SELECT "key" FROM pas_rate_limits')
    expect(rows.length).toBe(2)
    for (const row of rows as Array<{ key: string }>) {
      expect(row.key).toMatch(/^[0-9a-f]{64}$/)
      expect(row.key).not.toContain('victim')
      expect(row.key).not.toContain('203.0.113.7')
    }
  })

  it('prunes only stale buckets', async () => {
    const staleMs = Date.now() - 2 * 24 * 60 * 60 * 1000
    await handle.payload.create({
      collection: LIMITS,
      data: { key: 'stale', count: 9, lastRequest: staleMs } as never,
      overrideAccess: true,
    })
    await createConsumeRateLimit(handle.payload)({ key: 'fresh', limit: 5, windowMs: 60_000 })

    await pruneExpiredRateLimits(handle.payload)

    const { rows } = await pool.query('SELECT "key" FROM pas_rate_limits ORDER BY "key"')
    const keys = (rows as Array<{ key: string }>).map((r) => r.key)
    expect(keys).not.toContain('stale')
    expect(keys).toHaveLength(1)
  })

  it('serves Better Auth endpoint limits from the same table', async () => {
    const storage = createBetterAuthRateLimitStorage(createConsumeRateLimit(handle.payload))
    const rule = { window: 10, max: 3 }
    const results = []
    for (let i = 0; i < 4; i++)
      results.push(await storage.consume('203.0.113.9|/sign-in/email', rule))
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false])
    expect(results[3]?.retryAfter).toBeGreaterThanOrEqual(1)
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM pas_rate_limits')
    expect((rows[0] as { n: number }).n).toBe(1)
  })
})
