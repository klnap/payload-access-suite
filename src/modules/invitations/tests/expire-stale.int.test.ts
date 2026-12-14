import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { getAccessSuite } from '@klnap/payload-access-suite'
import {
  createEditorRole,
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { extractPool } from '../../../database/postgres/pg-host'

describe.skipIf(!intDatabaseConfigured)('api.invitations.expireStale (postgres)', () => {
  let handle: RbacIntHandle

  beforeAll(async () => {
    handle = await createRbacIntPayload()
  })
  afterAll(async () => {
    await handle?.destroy()
  })
  beforeEach(async () => {
    await handle.reset()
  })

  async function invite(label: string, expired: boolean) {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const issued = await api.users.create({
      email: `stale-${label}-${randomBytes(4).toString('hex')}@rbac-int.test`,
      firstName: label,
      lastName: 'Tester',
      roleIds: [roleId],
    })
    if (expired) {
      await extractPool(handle.payload).query(
        "UPDATE invitations SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1",
        [issued.invitationId]
      )
    }
    return issued.invitationId as string | number
  }

  const status = async (id: string | number) =>
    (
      (await handle.payload.findByID({
        collection: 'invitations',
        id,
        depth: 0,
        overrideAccess: true,
      })) as { status?: string }
    ).status

  it('expires only pending invitations past expiresAt and is repeatable', async () => {
    const stale = await invite('stale', true)
    const live = await invite('live', false)
    const api = getAccessSuite(handle.payload)

    const first = await api.invitations.expireStale()
    expect(first).toEqual({ scanned: 1, expired: [stale], errors: [] })
    expect(await status(stale)).toBe('expired')
    expect(await status(live)).toBe('pending')

    expect(await api.invitations.expireStale()).toEqual({ scanned: 0, expired: [], errors: [] })
  })

  it('honours the batch limit and the clock override', async () => {
    const a = await invite('a', true)
    const b = await invite('b', true)
    const live = await invite('later', false)
    const api = getAccessSuite(handle.payload)

    const batch = await api.invitations.expireStale({ limit: 1 })
    expect(batch.scanned).toBe(1)
    expect(batch.expired).toHaveLength(1)

    // A later clock only widens the scan: expiry itself is decided by database time under the lock.
    const farFuture = new Date(Date.now() + 365 * 24 * 3600 * 1000)
    const rest = await api.invitations.expireStale({ now: farFuture })
    expect(rest.scanned).toBeGreaterThanOrEqual(2)
    expect(rest.errors).toEqual([])
    expect([...batch.expired, ...rest.expired].map(String).sort()).toEqual(
      [a, b].map(String).sort()
    )
    expect(await status(live)).toBe('pending')
  })

  it('is safe when two runs overlap', async () => {
    const ids = [await invite('c1', true), await invite('c2', true), await invite('c3', true)]
    const api = getAccessSuite(handle.payload)
    const runs = await Promise.all([api.invitations.expireStale(), api.invitations.expireStale()])
    expect(runs.flatMap((run) => run.errors)).toEqual([])
    for (const id of ids) expect(await status(id)).toBe('expired')
    const claimed = runs.flatMap((run) => run.expired)
    expect(new Set(claimed).size).toBe(claimed.length)
  })
})
