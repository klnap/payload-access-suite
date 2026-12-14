import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { getAccessSuite } from '@klnap/payload-access-suite'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../../tests/helpers/rbac-int-payload'
import { extractPool } from '../../../../database/postgres/pg-host'

const SESSIONS = 'pas-sessions' as never
const ACCOUNTS = 'pas-accounts' as never
const RATE_LIMITS = 'pas-rate-limits' as never

describe.skipIf(!intDatabaseConfigured)('Auth Store collections (postgres)', () => {
  let handle: RbacIntHandle

  beforeAll(async () => {
    handle = await createRbacIntPayload()
  })

  afterAll(async () => {
    await handle?.destroy()
  })

  const sessionData = () => ({
    id: randomUUID(),
    token: randomUUID(),
    userId: randomUUID(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  })

  it('creates a table for each Auth Store collection through Payload', async () => {
    const pool = extractPool(handle.payload)
    for (const table of ['pas_sessions', 'pas_accounts', 'pas_verifications', 'pas_rate_limits']) {
      const { rows } = await pool.query('SELECT to_regclass($1) AS name', [`public.${table}`])
      expect(rows[0]?.name).toBe(table)
    }
    // A fresh installation creates only the canonical PAS resources, never the historical names.
    const { rows: historical } = await pool.query(
      `SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'payload\\_iam\\_%'`
    )
    expect(historical).toEqual([])
  })

  it('adds the Better Auth user columns to users', async () => {
    const pool = extractPool(handle.payload)
    const { rows } = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'users'
         AND column_name IN ('email_verified', 'two_factor_enabled')`
    )
    expect(rows.map((r) => r.column_name).sort()).toEqual(['email_verified', 'two_factor_enabled'])
  })

  it('stores and reads rows when Access Suite writes with overrideAccess, keeping its own id', async () => {
    const data = sessionData()
    await handle.payload.create({
      collection: SESSIONS,
      data: data as never,
      overrideAccess: true,
    })
    const found = (await handle.payload.findByID({
      collection: SESSIONS,
      id: data.id,
      overrideAccess: true,
    })) as unknown as { token: string; userId: string }
    expect(found.token).toBe(data.token)
    expect(found.userId).toBe(data.userId)
  })

  it('refuses every operation for any caller that does not override access', async () => {
    const data = sessionData()
    const root = {
      id: randomUUID(),
      collection: 'users',
      roles: [{ pasSystemRole: 'super-admin' }],
    } as never
    await expect(
      handle.payload.create({
        collection: SESSIONS,
        data: data as never,
        user: root,
        overrideAccess: false,
      })
    ).rejects.toThrow()
    await expect(
      handle.payload.find({ collection: SESSIONS, user: root, overrideAccess: false })
    ).rejects.toThrow()
    await expect(
      handle.payload.find({ collection: ACCOUNTS, overrideAccess: false })
    ).rejects.toThrow()
  })

  it('enforces unique session tokens', async () => {
    const data = sessionData()
    await handle.payload.create({ collection: SESSIONS, data: data as never, overrideAccess: true })
    await expect(
      handle.payload.create({
        collection: SESSIONS,
        data: { ...sessionData(), token: data.token } as never,
        overrideAccess: true,
      })
    ).rejects.toThrow()
  })

  it('enforces unique rate limit keys', async () => {
    const key = randomUUID()
    const bucket = { key, count: 1, lastRequest: Date.now() }
    await handle.payload.create({
      collection: RATE_LIMITS,
      data: bucket as never,
      overrideAccess: true,
    })
    await expect(
      handle.payload.create({
        collection: RATE_LIMITS,
        data: bucket as never,
        overrideAccess: true,
      })
    ).rejects.toThrow()
  })

  it('removes a deleted user’s sessions and credentials, and nobody else’s', async () => {
    const api = getAccessSuite(handle.payload)
    const role = await handle.payload.create({
      collection: 'roles',
      data: {
        name: `Purge-${randomUUID().slice(0, 6)}`,
        permissions: { collections: {}, globals: {}, register: {} },
      },
      overrideAccess: true,
    })
    const make = async () =>
      String(
        (
          (await api.users.create({
            email: `purge-${randomUUID().slice(0, 8)}@rbac-int.test`,
            firstName: 'Purge',
            lastName: 'Tester',
            roleIds: [String(role.id)],

            skipInvite: true,
          })) as { id: string }
        ).id
      )
    const doomed = await make()
    const bystander = await make()

    const seed = async (userId: string) => {
      await handle.payload.create({
        collection: SESSIONS,
        data: { ...sessionData(), userId } as never,
        overrideAccess: true,
      })
      await handle.payload.create({
        collection: ACCOUNTS,
        data: {
          id: randomUUID(),
          accountId: userId,
          providerId: `probe-${randomUUID().slice(0, 6)}`,
          userId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        } as never,
        overrideAccess: true,
      })
    }
    await seed(doomed)
    await seed(bystander)

    await api.users.delete({ userId: doomed })

    const rowsFor = async (collection: never, userId: string) =>
      (
        await handle.payload.find({
          collection,
          where: { userId: { equals: userId } },
          overrideAccess: true,
        })
      ).totalDocs
    expect(await rowsFor(SESSIONS, doomed)).toBe(0)
    expect(await rowsFor(ACCOUNTS, doomed)).toBe(0)
    expect(await rowsFor(SESSIONS, bystander)).toBe(1)
    expect(await rowsFor(ACCOUNTS, bystander)).toBe(1)
  })
})
