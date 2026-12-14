import { describe, expect, test } from 'bun:test'
import { createCompleteSetPassword } from '#accessSuite/modules/auth/methods/email-and-password/services/complete-set-password'
import { createGate } from '../helpers/deterministic-gate'

const STRONG = 'Correct-horse-battery-9'

/**
 * Deterministic interleaving: both redemptions pass the peek, then race to consume the one row.
 * The fake consume is atomic (the row is removed by whichever caller reaches it first), like the
 * database-backed Better Auth adapter. Only one redemption may reach the credential write.
 */
function harness(concurrentRedemptions = 1) {
  // Every redemption waits at the consume step until all of them have arrived, so the race is forced, not timed.
  let arrived = 0
  const allArrived = createGate()
  const rows = new Map<string, { value: string; expiresAt: Date }>([
    ['set-password:tok', { value: 'user-1', expiresAt: new Date(Date.now() + 60_000) }],
  ])
  const writes: string[] = []
  const auth = {
    $context: Promise.resolve({
      internalAdapter: {
        findVerificationValue: async (id: string) => rows.get(id) ?? null,
        consumeVerificationValue: async (id: string) => {
          arrived += 1
          if (arrived >= concurrentRedemptions) allArrived.release()
          await allArrived.gate
          const row = rows.get(id) ?? null
          rows.delete(id)
          return row
        },
        // Pre-fix API: deletes without reporting whether this caller won the row.
        deleteVerificationByIdentifier: async (id: string) => {
          rows.delete(id)
        },
        findAccounts: async () => [],
      },
    }),
  }
  const host = {
    authMethods: {},
    onAudit: () => {},
  } as never
  const facade = { findCredentialAccount: async () => null } as never
  const complete = createCompleteSetPassword(host, facade, auth as never, async ({ userId }) => {
    writes.push(userId)
  })
  return { complete, writes, rows }
}

describe('set-password token is single use under concurrency', () => {
  test('two simultaneous redemptions produce exactly one credential write', async () => {
    const { complete, writes } = harness(2)
    const results = await Promise.allSettled([
      complete({ token: 'tok', password: STRONG }),
      complete({ token: 'tok', password: STRONG }),
    ])
    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')
    expect(fulfilled.length).toBe(1)
    expect(rejected.length).toBe(1)
    expect(writes).toEqual(['user-1'])
  })

  test('a redemption after the token is consumed is refused', async () => {
    const { complete, writes } = harness()
    await complete({ token: 'tok', password: STRONG })
    await expect(complete({ token: 'tok', password: STRONG })).rejects.toThrow('invalid token')
    expect(writes).toEqual(['user-1'])
  })
})
