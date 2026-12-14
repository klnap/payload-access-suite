import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { handleEndpoints } from 'payload'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  PAS_INT_SECRET,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { API_TOKEN_PRINCIPAL_MARKER } from '../../../core/rbac/principals'
import { createApiToken } from '../domain/api-token'

const token = createApiToken(PAS_INT_SECRET)

async function rest(handle: RbacIntHandle, path: string, authorization?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (authorization) headers.authorization = authorization
  const response = await handleEndpoints({
    config: handle.payload.config,
    payloadInstanceCacheKey: handle.cacheKey,
    request: new Request(`http://rbac-int.test/api${path}`, { headers }),
  })
  return { status: response.status, body: await response.text() }
}

describe.skipIf(!intDatabaseConfigured)('API Tokens (postgres)', () => {
  let handle: RbacIntHandle
  let tokenId: string

  beforeAll(async () => {
    handle = await createRbacIntPayload({ apiTokens: true })
  })

  afterAll(async () => {
    await handle?.destroy()
  })

  beforeEach(async () => {
    await handle.reset()
    const doc = await handle.payload.db.create({
      collection: 'api-tokens',
      data: {
        name: 'integration token',
        tokenDigest: token.digest,
        permissions: {
          collections: { posts: { read: true } },
          globals: {},
          register: {},
        },
        createdBy: 'human-1',
        createdByLabel: 'admin@rbac-int.test',
        revokedAt: null,
        revokedByLabel: null,
        expiresAt: null,
        lastUsedAt: null,
      },
    })
    tokenId = String(doc.id)
  })

  it('authenticates as an independent principal and applies only explicit grants over REST', async () => {
    const auth = await handle.payload.auth({
      headers: new Headers({ authorization: `Bearer ${token.token}` }),
    })
    expect(auth.user).toMatchObject({
      id: tokenId,
      collection: 'api-tokens',
      [API_TOKEN_PRINCIPAL_MARKER]: true,
      permissions: {
        collections: { posts: { read: true } },
        globals: {},
        register: {},
      },
    })

    expect((await rest(handle, '/posts', `Bearer ${token.token}`)).status).toBe(200)
    expect((await rest(handle, '/api-tokens', `Bearer ${token.token}`)).status).toBe(403)
    expect((await rest(handle, '/posts')).status).toBe(403)
  })

  it('rejects unknown Bearer credentials before any human authentication fallback', async () => {
    const invalid = `pas_${'A'.repeat(43)}`
    const auth = await handle.payload.auth({
      headers: new Headers({ authorization: `Bearer ${invalid}` }),
    })
    expect(auth.user).toMatchObject({
      collection: 'api-tokens',
      accessSuiteApiTokenRejected: true,
    })
    expect((await rest(handle, '/posts', `Bearer ${invalid}`)).status).toBe(403)
  })

  it('keeps token issuance private to an authenticated Payload human session', async () => {
    expect((await rest(handle, '/api-tokens/issue')).status).toBe(403)
  })
})
