import { describe, expect, mock, test } from 'bun:test'
import { expireStaleInvitations } from './expire-stale-invitations'

describe('expireStaleInvitations', () => {
  test('expires each pending row past expiresAt', async () => {
    const expire = mock(async () => ({ ok: true }))
    const payload = {
      find: mock(async () => ({
        docs: [{ id: 'inv-a' }, { id: 2 }],
      })),
    }

    const result = await expireStaleInvitations({
      payload: payload as never,
      expire,
      now: new Date('2026-01-01T00:00:00.000Z'),
    })

    expect(result.scanned).toBe(2)
    expect(result.expired).toEqual(['inv-a', 2])
    expect(expire.mock.calls).toEqual([[{ invitationId: 'inv-a' }], [{ invitationId: 2 }]])
  })

  test('does not report rows that became live before the expiry lock', async () => {
    const expire = mock(async () => ({ ok: false }))
    const payload = {
      find: mock(async () => ({
        docs: [{ id: 'resent-invitation' }],
      })),
    }

    const result = await expireStaleInvitations({
      payload: payload as never,
      expire,
      now: new Date('2026-01-01T00:00:00.000Z'),
    })

    expect(result).toEqual({ scanned: 1, expired: [], errors: [] })
  })

  test('defaults to a batch of 100 and reports per-record failures', async () => {
    const find = mock(async (_args: { limit: number }) => ({ docs: [{ id: 'a' }, { id: 'b' }] }))
    const expire = mock(async ({ invitationId }: { invitationId: string | number }) => {
      if (invitationId === 'a') throw new Error('locked')
      return { ok: true }
    })

    const result = await expireStaleInvitations({ payload: { find } as never, expire })

    expect(find.mock.calls[0]?.[0].limit).toBe(100)
    expect(result.expired).toEqual(['b'])
    expect(result.errors).toEqual([{ invitationId: 'a', message: 'locked' }])
  })
})
