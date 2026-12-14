import { describe, expect, test } from 'bun:test'
import { API_TOKEN_PRINCIPAL_MARKER } from '../../../core/rbac/principals'
import { createApiToken } from '../domain/api-token'
import { createApiTokenAuthStrategy } from './auth-strategy'

const secret = 'test server secret'
const generated = createApiToken(secret)

function args(authorization: string, row: Record<string, unknown> | null) {
  const calls: unknown[] = []
  const req = { payload: { db: { updateOne: async () => undefined }, logger: { warn() {} } } }
  const payload = {
    db: {
      findOne: async (query: unknown) => {
        calls.push(query)
        return row
      },
      updateOne: async () => undefined,
    },
  }
  return {
    calls,
    input: {
      headers: new Headers({ authorization }),
      payload,
      req,
    },
  }
}

describe('API token authentication strategy', () => {
  test('authenticates exact Bearer tokens as independent machine principals', async () => {
    const row = {
      id: 'token-1',
      tokenDigest: generated.digest,
      permissions: { collections: { posts: { read: true } } },
      revokedAt: null,
      expiresAt: null,
      lastUsedAt: new Date(),
    }
    const { input, calls } = args(`Bearer ${generated.token}`, row)
    const result = await createApiTokenAuthStrategy(secret).authenticate(input as never)
    expect(calls).toHaveLength(1)
    expect(result.user).toMatchObject({
      id: 'token-1',
      collection: 'api-tokens',
      [API_TOKEN_PRINCIPAL_MARKER]: true,
      permissions: row.permissions,
    })
  })

  test('rejects malformed, unknown, revoked, and expired Access Suite Bearer tokens before fallback', async () => {
    const strategy = createApiTokenAuthStrategy(secret)
    const malformed = await strategy.authenticate(args('Bearer pas_bad', null).input as never)
    expect(malformed.user).toMatchObject({
      collection: 'api-tokens',
      accessSuiteApiTokenRejected: true,
    })
    const missing = await strategy.authenticate(
      args(`Bearer ${generated.token}`, null).input as never
    )
    expect(missing.user).toMatchObject({
      collection: 'api-tokens',
      accessSuiteApiTokenRejected: true,
    })
    const revoked = await strategy.authenticate(
      args(`Bearer ${generated.token}`, {
        id: 1,
        tokenDigest: generated.digest,
        revokedAt: new Date(),
      }).input as never
    )
    expect(revoked.user).toMatchObject({
      collection: 'api-tokens',
      accessSuiteApiTokenRejected: true,
    })
    const expired = await strategy.authenticate(
      args(`Bearer ${generated.token}`, {
        id: 1,
        tokenDigest: generated.digest,
        expiresAt: '2020-01-01T00:00:00.000Z',
      }).input as never
    )
    expect(expired.user).toMatchObject({
      collection: 'api-tokens',
      accessSuiteApiTokenRejected: true,
    })
  })

  test('ignores other authorization schemes so human session auth can continue', async () => {
    const { input, calls } = args('Basic dXNlcjpwYXNz', null)
    const result = await createApiTokenAuthStrategy(secret).authenticate(input as never)
    expect(result.user).toBeNull()
    expect(calls).toHaveLength(0)
  })

  test('rejects before fallback when token lookup fails', async () => {
    const input = {
      headers: new Headers({ authorization: `Bearer ${generated.token}` }),
      payload: {
        db: {
          findOne: async () => {
            throw new Error('database unavailable')
          },
        },
      },
    }
    const result = await createApiTokenAuthStrategy(secret).authenticate(input as never)
    expect(result.user).toMatchObject({
      collection: 'api-tokens',
      accessSuiteApiTokenRejected: true,
    })
  })
})
