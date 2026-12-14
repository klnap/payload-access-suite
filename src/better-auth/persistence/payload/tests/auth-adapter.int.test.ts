import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { getAccessSuite } from '@klnap/payload-access-suite'
import { betterAuth } from 'better-auth'
import { twoFactor } from 'better-auth/plugins'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../../tests/helpers/rbac-int-payload'
import { extractPool } from '../../../../database/postgres/pg-host'
import { createPayloadAuthAdapter } from '../index'
import { ACCOUNT_ADDITIONAL_FIELDS, VERIFICATION_ADDITIONAL_FIELDS } from '../schema-fields'

const hex = () => randomUUID().slice(0, 8)

describe.skipIf(!intDatabaseConfigured)(
  'Better Auth on the Payload Local API adapter (postgres)',
  () => {
    let handle: RbacIntHandle
    let userId: string
    let userEmail: string
    let ctx: any
    let adapter: any

    beforeAll(async () => {
      handle = await createRbacIntPayload({ otp: true })
      const role = await handle.payload.create({
        collection: 'roles',
        data: {
          name: `adapter-${hex()}`,
          permissions: { collections: {}, globals: {}, register: {} },
        },
        overrideAccess: true,
      })
      userEmail = `adapter-${hex()}@rbac-int.test`
      const user = await getAccessSuite(handle.payload).users.create({
        email: userEmail,
        firstName: 'Adapter',
        lastName: 'User',
        roleIds: [String(role.id)],

        skipInvite: true,
      })
      userId = String((user as { id: string }).id)

      const auth = betterAuth({
        secret: 'adapter-int-test-secret-with-32-chars!!',
        baseURL: 'http://localhost:3000',
        database: createPayloadAuthAdapter({ payload: handle.payload, usersSlug: 'users' }),
        advanced: { database: { generateId: () => randomUUID() } },
        account: { additionalFields: ACCOUNT_ADDITIONAL_FIELDS },
        verification: { additionalFields: VERIFICATION_ADDITIONAL_FIELDS },
        plugins: [twoFactor({ totpOptions: { disable: true } })],
        emailAndPassword: { enabled: true, disableSignUp: true },
        rateLimit: { enabled: false },
      })
      ctx = await auth.$context
      adapter = ctx.adapter
    })

    afterAll(async () => {
      await handle?.destroy()
    })

    it('reads the Payload user as the Better Auth user, with name derived from firstName and lastName', async () => {
      const found = await ctx.internalAdapter.findUserById(userId)
      expect(found?.id).toBe(userId)
      expect(found?.name).toBe('Adapter User')
      expect(found?.email).toBe(userEmail)
      const byEmail = await ctx.internalAdapter.findUserByEmail(userEmail)
      expect(byEmail?.user.id).toBe(userId)
    })

    it('derives the Better Auth name from the current Payload names and refuses to write it', async () => {
      const name = async () => (await ctx.internalAdapter.findUserById(userId))?.name
      const rename = (data: Record<string, unknown>) =>
        handle.payload.update({
          collection: 'users',
          id: userId,
          data,
          overrideAccess: true,
          context: { pasOp: 'USER_UPDATE' },
        })
      try {
        await rename({ lastName: 'Renamed' })
        expect(await name()).toBe('Adapter Renamed')
        await rename({ firstName: 'Zoë', lastName: 'van der Berg' })
        expect(await name()).toBe('Zoë van der Berg')
        expect((await ctx.internalAdapter.findUserByEmail(userEmail))?.user.name).toBe(
          'Zoë van der Berg'
        )
        await expect(
          ctx.internalAdapter.updateUser(userId, { name: 'Direct Edit' })
        ).rejects.toThrow()
        expect(await name()).toBe('Zoë van der Berg')
      } finally {
        await rename({ firstName: 'Adapter', lastName: 'User' })
      }
    })

    it('creates, finds and deletes a session through the adapter', async () => {
      const session = await ctx.internalAdapter.createSession(userId)
      expect(session.userId).toBe(userId)
      const found = await ctx.internalAdapter.findSession(session.token)
      expect(found?.session.token).toBe(session.token)
      expect(found?.user.id).toBe(userId)
      await ctx.internalAdapter.deleteSession(session.token)
      expect(await ctx.internalAdapter.findSession(session.token)).toBeNull()
    })

    it('refuses to create or delete a user through Better Auth', async () => {
      await expect(
        adapter.create({ model: 'user', data: { email: `x-${hex()}@rbac-int.test`, name: 'x' } })
      ).rejects.toThrow(/creating users/)
      await expect(
        adapter.delete({ model: 'user', where: [{ field: 'id', value: userId }] })
      ).rejects.toThrow(/deleting users/)
    })

    it('lets Better Auth change only the allowed user fields', async () => {
      await adapter.update({
        model: 'user',
        where: [{ field: 'id', value: userId }],
        update: { twoFactorEnabled: true },
      })
      const after = (await handle.payload.findByID({
        collection: 'users',
        id: userId,
        overrideAccess: true,
      })) as unknown as { twoFactorEnabled?: boolean }
      expect(after.twoFactorEnabled).toBe(true)
      // Fields outside Better Auth's own user schema never reach the collection: the adapter factory drops them.
      await adapter.update({
        model: 'user',
        where: [{ field: 'id', value: userId }],
        update: { isActive: false },
      })
      const stillActive = (await handle.payload.findByID({
        collection: 'users',
        id: userId,
        overrideAccess: true,
      })) as unknown as { isActive?: boolean }
      expect(stillActive.isActive).not.toBe(false)
      // Fields inside the schema but not on the allow list are refused.
      await expect(
        adapter.update({
          model: 'user',
          where: [{ field: 'id', value: userId }],
          update: { email: `changed-${hex()}@rbac-int.test` },
        })
      ).rejects.toThrow(/users\.email/)
    })

    it('updates system flags of a user that currently holds no roles', async () => {
      const role = await handle.payload.create({
        collection: 'roles',
        data: {
          name: `bare-${hex()}`,
          permissions: { collections: {}, globals: {}, register: {} },
        },
        overrideAccess: true,
      })
      const bare = (await getAccessSuite(handle.payload).users.create({
        email: `bare-${hex()}@rbac-int.test`,
        firstName: 'Bare',
        lastName: 'User',
        roleIds: [String(role.id)],

        skipInvite: true,
      })) as { id: string }
      await extractPool(handle.payload).query(
        `DELETE FROM users_rels WHERE parent_id = $1 AND path = 'roles'`,
        [bare.id]
      )
      await adapter.update({
        model: 'user',
        where: [{ field: 'id', value: bare.id }],
        update: { twoFactorEnabled: true },
      })
      const { rows } = await extractPool(handle.payload).query(
        'SELECT two_factor_enabled FROM users WHERE id = $1',
        [bare.id]
      )
      expect(rows[0]?.two_factor_enabled).toBe(true)
    })

    it('rolls a transaction back when the callback throws', async () => {
      const token = `tx-${randomUUID()}`
      await expect(
        adapter.transaction(async (trx: { create: (a: unknown) => Promise<unknown> }) => {
          await trx.create({
            model: 'session',
            data: {
              userId,
              token,
              expiresAt: new Date(Date.now() + 60_000),
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          })
          throw new Error('abort')
        })
      ).rejects.toThrow('abort')
      expect(
        await adapter.findOne({ model: 'session', where: [{ field: 'token', value: token }] })
      ).toBeNull()
    })

    it('commits a transaction when the callback succeeds', async () => {
      const token = `tx-${randomUUID()}`
      await adapter.transaction(async (trx: { create: (a: unknown) => Promise<unknown> }) => {
        await trx.create({
          model: 'session',
          data: {
            userId,
            token,
            expiresAt: new Date(Date.now() + 60_000),
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        })
      })
      expect(
        await adapter.findOne({ model: 'session', where: [{ field: 'token', value: token }] })
      ).not.toBeNull()
    })

    it('redeems a single-use verification value exactly once under concurrency', async () => {
      const identifier = `once-${randomUUID()}`
      await adapter.create({
        model: 'verification',
        data: {
          identifier,
          value: 'secret',
          expiresAt: new Date(Date.now() + 60_000),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      })
      const claim = () =>
        adapter.consumeOne({
          model: 'verification',
          where: [{ field: 'identifier', value: identifier }],
        })
      const results = await Promise.all(Array.from({ length: 8 }, claim))
      expect(results.filter((r) => r !== null)).toHaveLength(1)
      expect(
        await adapter.count({
          model: 'verification',
          where: [{ field: 'identifier', value: identifier }],
        })
      ).toBe(0)
    })

    it('increments a counter atomically under concurrency', async () => {
      const row = await adapter.create({
        model: 'twoFactor',
        data: { userId, secret: 's', backupCodes: 'b', failedVerificationCount: 0 },
      })
      const bump = () =>
        adapter.incrementOne({
          model: 'twoFactor',
          where: [{ field: 'id', value: row.id }],
          increment: { failedVerificationCount: 1 },
        })
      await Promise.all(Array.from({ length: 10 }, bump))
      const after = await adapter.findOne({
        model: 'twoFactor',
        where: [{ field: 'id', value: row.id }],
      })
      expect(Number(after.failedVerificationCount)).toBe(10)
    })

    it('refuses queries it cannot answer exactly', async () => {
      await expect(
        adapter.findMany({
          model: 'session',
          where: [{ field: 'token', operator: 'contains', value: 'x' }],
          limit: 5,
        })
      ).rejects.toThrow(/unsupported/)
    })

    it('removes expired rows with a less-than delete', async () => {
      const identifier = `old-${randomUUID()}`
      await adapter.create({
        model: 'verification',
        data: {
          identifier,
          value: 'v',
          expiresAt: new Date(Date.now() - 60_000),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      })
      const removed = await adapter.deleteMany({
        model: 'verification',
        where: [{ field: 'expiresAt', operator: 'lt', value: new Date() }],
      })
      expect(removed).toBeGreaterThanOrEqual(1)
      expect(
        await adapter.count({
          model: 'verification',
          where: [{ field: 'identifier', value: identifier }],
        })
      ).toBe(0)
    })
  }
)
