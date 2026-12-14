import type { Pool } from 'pg'

/**
 * One-shot barrier: `reached` resolves when the gated code arrives, and the code waits on `gate` until
 * the test calls `release`. Coordinates interleavings without timing assumptions.
 */
export function createGate() {
  let release!: () => void
  let markReached!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const reached = new Promise<void>((resolve) => {
    markReached = resolve
  })
  return { gate, reached, release, markReached }
}

/**
 * Waits until some session (or, with `applicationName`, a session of that application) is queued on an
 * advisory lock that another session holds. Polls database state (pg_locks), not elapsed time, and fails if the
 * expected blocking never happens.
 */
export async function waitForBlockedAdvisoryLock(
  pool: Pick<Pool, 'query'>,
  options: { applicationName?: string; attempts?: number } = {}
) {
  const { applicationName, attempts = 400 } = options
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS waiting
       FROM pg_locks AS locks
       JOIN pg_stat_activity AS activity USING (pid)
       WHERE locks.locktype = 'advisory' AND NOT locks.granted
         AND ($1::text IS NULL OR activity.application_name = $1)`,
      [applicationName ?? null]
    )
    if (Number(rows[0]?.waiting ?? 0) > 0) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('expected a session to block on an advisory lock; none did')
}
