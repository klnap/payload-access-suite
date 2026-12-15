import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { getAccessSuite } from '@klnap/payload-access-suite'
import { handleEndpoints } from 'payload'
import {
  createGate,
  waitForBlockedAdvisoryLock,
} from '../../../../tests/helpers/deterministic-gate'
import {
  createEditorRole,
  createRbacIntPayload,
  intDatabaseConfigured,
  PAS_INT_SECRET,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { BA_ADMIN_SESSION_CHANNEL } from '../../../better-auth/security/admin-session'
import { API_TOKEN_PRINCIPAL_MARKER } from '../../../core/rbac/principals'
import { extractPool } from '../../../database/postgres/pg-host'
import { runWithInternalOperation } from '../../../payload/context/operation-als'
import { bootstrapSuperAdmin } from '../../bootstrap/services/bootstrap-super-admin'
import { createApiToken } from '../domain/api-token'

const token = createApiToken(PAS_INT_SECRET)
const GRANTS = { collections: { posts: { read: true } }, globals: {}, register: {} }

async function rest(handle: RbacIntHandle, path: string, authorization?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (authorization) headers.authorization = authorization
  const response = await handleEndpoints({
    config: handle.payload.config,
    payloadInstanceCacheKey: handle.cacheKey,
    request: new Request(`http://rbac-int.test/api${path}`, { headers }),
  })
  return response.status
}

/** Bearer authentication through Payload's real auth path; true only for an active token principal. */
async function bearerAuthenticates(handle: RbacIntHandle): Promise<boolean> {
  const auth = await handle.payload.auth({
    headers: new Headers({ authorization: `Bearer ${token.token}` }),
  })
  const user = auth.user as Record<string, unknown> | null
  return Boolean(
    user && user[API_TOKEN_PRINCIPAL_MARKER] === true && !user.accessSuiteApiTokenRejected
  )
}

async function humanSession(handle: RbacIntHandle, userId: string) {
  const doc = await handle.payload.findByID({
    collection: 'users',
    id: userId,
    depth: 1,
    overrideAccess: true,
  })
  return { ...(doc as object), authChannel: BA_ADMIN_SESSION_CHANNEL } as never
}

async function storedToken(handle: RbacIntHandle, id: string) {
  return (await handle.payload.findByID({
    collection: 'api-tokens',
    id,
    depth: 0,
    overrideAccess: true,
  })) as Record<string, any>
}

async function rotateThroughIssueEndpoint(handle: RbacIntHandle, id: string, userId: string) {
  const endpoint = handle.payload.config.collections
    .find((collection) => collection.slug === 'api-tokens')
    ?.endpoints?.find((item) => item.path === '/issue')
  if (!endpoint?.handler) throw new Error('API token issue endpoint is not configured')
  const request = Object.assign(
    new Request('http://rbac-int.test/api/api-tokens/issue', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rotateTokenId: id }),
    }),
    {
      user: await humanSession(handle, userId),
      context: {},
      payload: handle.payload,
    }
  )
  return endpoint.handler(request as never)
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

describe.skipIf(!intDatabaseConfigured)(
  'API token lifecycle through Payload operations (postgres)',
  () => {
    let handle: RbacIntHandle
    let tokenId: string
    let rootId: string
    let superAdminRoleId: string
    let editorId: string
    let editorRoleId: string

    beforeAll(async () => {
      handle = await createRbacIntPayload({ apiTokens: true })
    })

    afterAll(async () => {
      await handle?.destroy()
    })

    beforeEach(async () => {
      await handle.reset()
      const root = await bootstrapSuperAdmin(handle.payload, {
        email: 'token-root@rbac-int.test',
        password: 'Aa1!aaaaaaaaaa',
        firstName: 'Token',
        lastName: 'Super Admin',
      })
      rootId = root.userId
      superAdminRoleId = root.roleId
      editorRoleId = await createEditorRole(handle.payload, {
        users: { read: true },
        'api-tokens': { read: true, update: true, delete: true },
        posts: { read: true },
      })
      await runWithInternalOperation(
        {
          kind: 'USER_ROLES_UPDATE',
          model: 'users',
          targetId: rootId,
          fields: ['roles', 'pasSessionGeneration'],
        },
        async () => {
          await handle.payload.update({
            collection: 'users',
            id: rootId,
            data: { roles: [superAdminRoleId, editorRoleId] },
            overrideAccess: true,
            context: { pasOp: 'USER_ROLES_UPDATE' },
          })
        }
      )
      const editor = await getAccessSuite(handle.payload).users.create({
        email: 'token-editor@rbac-int.test',
        firstName: 'Token',
        lastName: 'Editor',
        roleIds: [editorRoleId],

        skipInvite: true,
      })
      editorId = String((editor as { id: string | number }).id)
      // Seeded like the production issue path, with a future expiry and posts read only.
      const doc = await handle.payload.db.create({
        collection: 'api-tokens',
        data: {
          name: 'integration token',
          tokenDigest: token.digest,
          permissions: GRANTS,
          createdBy: rootId,
          createdByLabel: 'token-root@rbac-int.test',
          revokedAt: null,
          revokedByLabel: null,
          expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
          lastUsedAt: null,
        },
      })
      tokenId = String(doc.id)
    })

    const updateAsSuperAdmin = async (data: Record<string, unknown>) =>
      handle.payload.update({
        collection: 'api-tokens',
        id: tokenId,
        data: data as never,
        user: (await humanSession(handle, rootId)) as never,
        overrideAccess: false,
      })

    it('issues a token through the native create path and still refuses supplied system fields', async () => {
      const issued = (await handle.payload.create({
        collection: 'api-tokens',
        data: {
          name: 'issued through create',
          expiresAt: null,
          description: null,
          permissions: GRANTS,
        } as never,
        user: (await humanSession(handle, rootId)) as never,
        overrideAccess: false,
        depth: 0,
        context: { accessSuiteApiTokenIssue: true },
      } as never)) as Record<string, unknown>
      expect(String(issued.createdApiToken)).toMatch(/^pas_/)
      expect(issued.tokenDigest).toBeUndefined()

      // Field access drops a supplied digest before the hooks run; the stored digest is the server's own.
      const forged = (await handle.payload.create({
        collection: 'api-tokens',
        data: { name: 'forged', tokenDigest: 'attacker-digest', permissions: GRANTS } as never,
        user: (await humanSession(handle, rootId)) as never,
        overrideAccess: false,
        depth: 0,
        context: { accessSuiteApiTokenIssue: true },
      } as never)) as Record<string, unknown>
      // Raw row: afterRead strips tokenDigest from API reads.
      const stored = (await handle.payload.db.findOne({
        collection: 'api-tokens',
        where: { id: { equals: forged.id } },
      })) as Record<string, unknown>
      expect(stored.tokenDigest).not.toBe('attacker-digest')
      expect(stored.tokenDigest).toMatch(/^[a-f0-9]{64}$/)
    })

    it('atomically replaces a token, preserves its grant and metadata, and invalidates the old secret', async () => {
      await updateAsSuperAdmin({ name: 'rotation target', description: 'kept on rotation' })
      const old = await storedToken(handle, tokenId)
      const response = await rotateThroughIssueEndpoint(handle, tokenId, rootId)
      expect(response.status).toBe(200)
      const body = (await response.json()) as {
        doc: { id: string | number; name: string; description: string; permissions: unknown }
        token: string
      }
      expect(body.token).toMatch(/^pas_/)
      expect(body.doc.id).not.toBe(tokenId)
      expect(body.doc).toMatchObject({
        name: old.name,
        description: old.description,
        permissions: old.permissions,
        expiresAt: old.expiresAt,
      })
      expect((await storedToken(handle, tokenId)).revokedAt).toBeTruthy()
      expect((await storedToken(handle, String(body.doc.id))).expiresAt).toEqual(old.expiresAt)
      expect(await bearerAuthenticates(handle)).toBe(false)
      const replacementAuth = await handle.payload.auth({
        headers: new Headers({ authorization: `Bearer ${body.token}` }),
      })
      expect(replacementAuth.user).toMatchObject({ id: body.doc.id, collection: 'api-tokens' })
      expect(body.doc).not.toHaveProperty('tokenDigest')
    })

    it('rolls back replacement when the actor exceeds their permission ceiling', async () => {
      await updateAsSuperAdmin({
        permissions: {
          collections: { posts: { read: true, update: true } },
          globals: {},
          register: {},
        },
      })
      const response = await rotateThroughIssueEndpoint(handle, tokenId, editorId)
      expect(response.status).toBe(400)
      const tokens = await handle.payload.find({
        collection: 'api-tokens',
        where: { name: { equals: 'integration token' } },
        depth: 0,
        overrideAccess: true,
      })
      expect(tokens.docs).toHaveLength(1)
      expect((await storedToken(handle, tokenId)).revokedAt).toBeNull()
      expect(await bearerAuthenticates(handle)).toBe(true)
    })

    it('does not rotate an already revoked token', async () => {
      await updateAsSuperAdmin({ revoke: true })
      const response = await rotateThroughIssueEndpoint(handle, tokenId, rootId)
      expect(response.status).toBe(409)
      const tokens = await handle.payload.find({
        collection: 'api-tokens',
        where: { name: { equals: 'integration token' } },
        depth: 0,
        overrideAccess: true,
      })
      expect(tokens.docs).toHaveLength(1)
      expect((await storedToken(handle, tokenId)).revokedAt).toBeTruthy()
    })

    it('serializes simultaneous rotation requests so only one replacement is issued', async () => {
      const responses = await Promise.all([
        rotateThroughIssueEndpoint(handle, tokenId, rootId),
        // PostgreSQL serial IDs such as "01" and "1" address the same row.
        rotateThroughIssueEndpoint(handle, tokenId.padStart(tokenId.length + 1, '0'), rootId),
      ])
      expect(responses.filter((response) => response.status === 200)).toHaveLength(1)
      expect(responses.filter((response) => response.status >= 400)).toHaveLength(1)
      const tokens = await handle.payload.find({
        collection: 'api-tokens',
        where: { name: { equals: 'integration token' } },
        depth: 0,
        overrideAccess: true,
      })
      expect(tokens.docs).toHaveLength(2)
      expect((await storedToken(handle, tokenId)).revokedAt).toBeTruthy()
    })

    it('accepts a native update that echoes unchanged system fields and persists the metadata edit', async () => {
      const before = await storedToken(handle, tokenId)
      await handle.payload.update({
        collection: 'api-tokens',
        id: tokenId,
        data: {
          name: 'edited',
          tokenDigest: before.tokenDigest,
          createdBy: before.createdBy,
        } as never,
        user: (await humanSession(handle, rootId)) as never,
        overrideAccess: false,
      })
      const after = await storedToken(handle, tokenId)
      expect(after.name).toBe('edited')
      expect(after.tokenDigest).toBe(before.tokenDigest)
      expect(after.createdBy).toBe(before.createdBy)
      expect(await bearerAuthenticates(handle)).toBe(true)
    })

    it('accepts a partial metadata update that omits system fields', async () => {
      await updateAsSuperAdmin({ name: 'partial' })
      expect((await storedToken(handle, tokenId)).name).toBe('partial')
      expect(await bearerAuthenticates(handle)).toBe(true)
    })

    it('does not persist a changed credential digest: field access drops it and the stored digest is unchanged', async () => {
      const before = await storedToken(handle, tokenId)
      await updateAsSuperAdmin({ tokenDigest: 'attacker-digest' })
      expect((await storedToken(handle, tokenId)).tokenDigest).toBe(before.tokenDigest)
      expect(await bearerAuthenticates(handle)).toBe(true)
    })

    it('does not persist a changed creator: field access drops it and the stored creator is unchanged', async () => {
      await updateAsSuperAdmin({ createdBy: 'someone-else' })
      expect((await storedToken(handle, tokenId)).createdBy).toBe(rootId)
    })

    it('an authorized administrator can expand and reduce grants within the ceiling', async () => {
      await updateAsSuperAdmin({
        permissions: {
          collections: { posts: { read: true, update: true } },
          globals: {},
          register: {},
        },
      })
      expect((await storedToken(handle, tokenId)).permissions.collections.posts.update).toBe(true)
      await updateAsSuperAdmin({ permissions: GRANTS })
      expect(
        (await storedToken(handle, tokenId)).permissions.collections.posts.update
      ).toBeUndefined()
    })

    it('rejects permission expansion beyond the editor ceiling and keeps the stored grants', async () => {
      const before = await storedToken(handle, tokenId)
      await expect(
        handle.payload.update({
          collection: 'api-tokens',
          id: tokenId,
          data: {
            permissions: {
              collections: { posts: { read: true, create: true } },
              globals: {},
              register: {},
            },
          } as never,
          user: (await humanSession(handle, editorId)) as never,
          overrideAccess: false,
        })
      ).rejects.toThrow()
      expect((await storedToken(handle, tokenId)).permissions).toEqual(before.permissions)
    })

    it('revocation succeeds, records server-generated metadata, and the bearer stops authenticating', async () => {
      expect(await bearerAuthenticates(handle)).toBe(true)
      await updateAsSuperAdmin({ revoke: true })
      const revoked = await storedToken(handle, tokenId)
      expect(revoked.revokedAt).toBeTruthy()
      expect(revoked.revokedByLabel).toBe('token-root@rbac-int.test')
      expect(await bearerAuthenticates(handle)).toBe(false)
      expect(await rest(handle, '/posts', `Bearer ${token.token}`)).toBe(403)
    })

    it('repeated revocation is rejected and keeps the original revocation time', async () => {
      await updateAsSuperAdmin({ revoke: true })
      const first = (await storedToken(handle, tokenId)).revokedAt
      await expect(updateAsSuperAdmin({ revoke: true })).rejects.toThrow()
      expect((await storedToken(handle, tokenId)).revokedAt).toEqual(first)
    })

    it('a revoked token cannot be reactivated', async () => {
      await updateAsSuperAdmin({ revoke: true })
      const revokedAt = (await storedToken(handle, tokenId)).revokedAt
      await expect(updateAsSuperAdmin({ revokedAt: null })).rejects.toThrow()
      await expect(updateAsSuperAdmin({ name: 'back again' })).rejects.toThrow()
      expect((await storedToken(handle, tokenId)).revokedAt).toEqual(revokedAt)
      expect(await bearerAuthenticates(handle)).toBe(false)
    })

    it('an active token cannot be deleted to bypass revocation', async () => {
      await expect(
        handle.payload.delete({
          collection: 'api-tokens',
          id: tokenId,
          user: (await humanSession(handle, rootId)) as never,
          overrideAccess: false,
        })
      ).rejects.toThrow('Revoke or expire the API token before deleting it')
      expect(await storedToken(handle, tokenId)).toBeTruthy()
      expect(await bearerAuthenticates(handle)).toBe(true)
    })

    it('an inactive token remains deletable under the existing authorization rules', async () => {
      await updateAsSuperAdmin({ revoke: true })
      await handle.payload.delete({
        collection: 'api-tokens',
        id: tokenId,
        user: (await humanSession(handle, rootId)) as never,
        overrideAccess: false,
      })
      const rows = await extractPool(handle.payload).query(
        'SELECT count(*)::int AS n FROM api_tokens WHERE id = $1',
        [tokenId]
      )
      expect(Number(rows.rows[0]?.n)).toBe(0)
    })

    it('a metadata edit that starts after a revocation cannot reactivate the token or undo it', async () => {
      // The lifecycle lock is taken before the original document is loaded, so a late edit reads the
      // committed revocation and is refused.
      const collection = handle.payload.collections['api-tokens']!.config
      const gate = createGate()
      let paused = false
      const barrier = async ({ args, operation }: any) => {
        if (operation === 'update' && !paused && args.data?.name === 'stale edit') {
          paused = true
          gate.markReached()
          await gate.gate
        }
      }
      collection.hooks!.beforeOperation!.unshift(barrier as never)
      let stale: Promise<string> | undefined
      try {
        stale = updateAsSuperAdmin({ name: 'stale edit' }).then(
          () => 'updated',
          (error: unknown) => `rejected: ${errorMessage(error)}`
        )
        await gate.reached
        await updateAsSuperAdmin({ revoke: true })
        gate.release()
        expect((await stale).startsWith('rejected')).toBe(true)
        const stored = await storedToken(handle, tokenId)
        expect(stored.revokedAt).toBeTruthy()
        expect(stored.name).toBe('integration token')
        expect(await bearerAuthenticates(handle)).toBe(false)
      } finally {
        gate.release()
        await stale?.catch(() => undefined)
        collection.hooks!.beforeOperation = collection.hooks!.beforeOperation!.filter(
          (hook) => hook !== (barrier as never)
        )
      }
    })

    it('a concurrent edit and revocation both persist in commit order', async () => {
      const collection = handle.payload.collections['api-tokens']!.config
      const gate = createGate()
      let paused = false
      const barrier = async ({ data, originalDoc }: any) => {
        if (!paused && data?.name === 'in-flight edit' && originalDoc?.id != null) {
          paused = true
          gate.markReached()
          await gate.gate
        }
        return data
      }
      collection.hooks!.beforeChange!.push(barrier as never)
      try {
        const edit = updateAsSuperAdmin({ name: 'in-flight edit' })
        await gate.reached
        const revoke = updateAsSuperAdmin({ revoke: true })
        await waitForBlockedAdvisoryLock(extractPool(handle.payload))
        gate.release()
        await edit
        await revoke
        const stored = await storedToken(handle, tokenId)
        expect(stored.name).toBe('in-flight edit')
        expect(stored.revokedAt).toBeTruthy()
        expect(await bearerAuthenticates(handle)).toBe(false)
      } finally {
        gate.release()
        collection.hooks!.beforeChange = collection.hooks!.beforeChange!.filter(
          (hook) => hook !== (barrier as never)
        )
      }
    })
  }
)
