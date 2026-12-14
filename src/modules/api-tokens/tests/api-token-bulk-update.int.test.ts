import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  PAS_INT_SECRET,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { BA_ADMIN_SESSION_CHANNEL } from '../../../better-auth/security/admin-session'
import { bootstrapSuperAdmin } from '../../bootstrap/services/bootstrap-super-admin'
import { createApiToken } from '../domain/api-token'

const token = createApiToken(PAS_INT_SECRET)
const GRANTS = { collections: { posts: { read: true } }, globals: {}, register: {} }

describe.skipIf(!intDatabaseConfigured)('API token revocation survives a bulk update', () => {
  let handle: RbacIntHandle
  let rootId: string
  let tokenId: string

  beforeAll(async () => {
    handle = await createRbacIntPayload({ apiTokens: true })
  })

  afterAll(async () => {
    await handle?.destroy()
  })

  beforeEach(async () => {
    await handle.reset()
    const root = await bootstrapSuperAdmin(handle.payload, {
      email: 'bulk-super-admin@rbac-int.test',
      password: 'Aa1!aaaaaaaaaa',
      firstName: 'Bulk',
      lastName: 'Super Admin',
    })
    rootId = root.userId
    const doc = await handle.payload.db.create({
      collection: 'api-tokens',
      data: {
        name: 'bulk token',
        tokenDigest: token.digest,
        permissions: GRANTS,
        createdBy: rootId,
        createdByLabel: 'bulk-super-admin@rbac-int.test',
        revokedAt: null,
        revokedByLabel: null,
        expiresAt: null,
        lastUsedAt: null,
      },
    })
    tokenId = String(doc.id)
  })

  const superAdminSession = async () => {
    const doc = await handle.payload.findByID({
      collection: 'users',
      id: rootId,
      depth: 1,
      overrideAccess: true,
    })
    return { ...(doc as object), authChannel: BA_ADMIN_SESSION_CHANNEL } as never
  }

  const stored = async () =>
    (await handle.payload.findByID({
      collection: 'api-tokens',
      id: tokenId,
      depth: 0,
      overrideAccess: true,
    })) as Record<string, any>

  it('refuses a bulk update and keeps a revocation committed while it ran', async () => {
    const user = await superAdminSession()
    const revoke = () =>
      handle.payload.update({
        collection: 'api-tokens',
        id: tokenId,
        data: { revoke: true } as never,
        user,
        overrideAccess: false,
      })
    const original = handle.payload.db.find.bind(handle.payload.db)
    let revokedDuringBulk = false
    // A bulk update reads its candidate rows first. Commit a revocation right after that read, if it ever happens.
    ;(handle.payload.db as { find: unknown }).find = async (args: { collection?: string }) => {
      const result = await original(args as never)
      if (args.collection === 'api-tokens' && !revokedDuringBulk) {
        revokedDuringBulk = true
        await revoke()
      }
      return result
    }
    try {
      await handle.payload
        .update({
          collection: 'api-tokens',
          where: { id: { equals: tokenId } },
          data: { name: 'renamed in bulk' } as never,
          user,
          overrideAccess: false,
        })
        .catch(() => undefined)
    } finally {
      ;(handle.payload.db as { find: unknown }).find = original
    }
    if (!revokedDuringBulk) await revoke()
    const after = await stored()
    // The revocation first: a stale bulk snapshot must never clear it.
    expect(after.revokedAt).toBeTruthy()
    expect(after.revokedByLabel).toBeTruthy()
    expect(after.name).toBe('bulk token')
  })
})
