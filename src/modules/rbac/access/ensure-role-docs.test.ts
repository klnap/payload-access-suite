import { describe, expect, test } from 'bun:test'
import { ensureRoleDocs, invalidateApiTokenAuthorizationCache } from './ensure-role-docs'

function fakeReq(user: unknown, rows: Record<string, unknown>[] = []) {
  const calls: Array<Record<string, unknown>> = []
  return {
    calls,
    req: {
      user,
      payload: {
        find: async (args: Record<string, unknown>) => {
          calls.push(args)
          const ids = ((args.where as { id: { in: string[] } }).id.in ?? []).map(String)
          return { docs: rows.filter((row) => ids.includes(String(row.id))) }
        },
        findByID: async (args: Record<string, unknown>) => {
          calls.push(args)
          return rows.find((row) => String(row.id) === String(args.id)) ?? null
        },
      },
    },
  }
}

describe('ensureRoleDocs', () => {
  test('replaces human role IDs with role documents', async () => {
    const user = { collection: 'users', roles: [1, '2'] }
    const { req, calls } = fakeReq(user, [
      { id: 1, name: 'reader' },
      { id: 2, name: 'writer' },
    ])
    await ensureRoleDocs(req as never)
    expect(user.roles).toEqual([
      { id: 1, name: 'reader' },
      { id: 2, name: 'writer' },
    ])
    expect(calls[0]).toMatchObject({ collection: 'roles', depth: 0, overrideAccess: true })
  })

  test('does not query already populated roles or anonymous users', async () => {
    const populated = fakeReq({ roles: [{ id: 1, name: 'reader' }] })
    await ensureRoleDocs(populated.req as never)
    expect(populated.calls).toHaveLength(0)
    const anonymous = fakeReq(null)
    await ensureRoleDocs(anonymous.req as never)
    expect(anonymous.calls).toHaveLength(0)
  })

  test('loads current token grants without roles or creator inheritance', async () => {
    const user = {
      id: 'token-1',
      collection: 'api-tokens',
      accessSuiteApiTokenPrincipal: true,
      roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }],
      permissions: { collections: { stale: { read: true } } },
    }
    const { req, calls } = fakeReq(user, [
      {
        id: 'token-1',
        revokedAt: null,
        expiresAt: '2027-01-01T00:00:00.000Z',
        permissions: { collections: { posts: { read: true } } },
        createdBy: 'human-1',
      },
    ])
    await ensureRoleDocs(req as never, 'staff')
    expect(user).toMatchObject({
      permissions: { collections: { posts: { read: true } } },
      status: 'active',
      isActive: true,
      roles: [],
      collection: 'api-tokens',
    })
    expect(calls).toEqual([
      expect.objectContaining({
        collection: 'api-tokens',
        id: 'token-1',
        overrideAccess: true,
        req,
      }),
    ])
  })

  test('revoked, expired, and missing tokens fail closed', async () => {
    const cases = [
      { revokedAt: new Date(), expiresAt: null, status: 'revoked' },
      { revokedAt: null, expiresAt: '2020-01-01T00:00:00.000Z', status: 'expired' },
    ]
    for (const token of cases) {
      const user = {
        id: 'token-1',
        collection: 'api-tokens',
        accessSuiteApiTokenPrincipal: true,
        permissions: { collections: { posts: { read: true } } },
      }
      const { req } = fakeReq(user, [{ id: 'token-1', ...token }])
      await ensureRoleDocs(req as never)
      expect(user).toMatchObject({ isActive: false, status: token.status })
      expect(user.permissions).toBeUndefined()
    }
    const missing = {
      id: 'missing',
      collection: 'api-tokens',
      accessSuiteApiTokenPrincipal: true,
      permissions: { collections: { posts: { read: true } } },
    }
    const { req } = fakeReq(missing)
    await ensureRoleDocs(req as never)
    expect(missing.isActive).toBe(false)
    expect(missing.permissions).toBeUndefined()
  })

  test('caches token resolution only for the current request and supports invalidation', async () => {
    const user = { id: 'token-1', collection: 'api-tokens', accessSuiteApiTokenPrincipal: true }
    const { req, calls } = fakeReq(user, [{ id: 'token-1', revokedAt: null, permissions: {} }])
    await ensureRoleDocs(req as never)
    await ensureRoleDocs(req as never)
    expect(calls).toHaveLength(1)
    invalidateApiTokenAuthorizationCache(req)
    await ensureRoleDocs(req as never)
    expect(calls).toHaveLength(2)
  })

  test('rejects a malformed Bearer strategy principal without resolving a token', async () => {
    const user = {
      id: 'invalid-api-token',
      collection: 'api-tokens',
      accessSuiteApiTokenPrincipal: true,
      accessSuiteApiTokenRejected: true,
    }
    const { req, calls } = fakeReq(user)
    await ensureRoleDocs(req as never)
    expect(user.isActive).toBe(false)
    expect(user.permissions).toBeUndefined()
    expect(calls).toHaveLength(0)
  })
})

test('concurrent field callbacks share one read only for the current actor and transaction', async () => {
  const { req, calls } = fakeReq({ id: 'a', roles: [1, 2] }, [{ id: 1 }, { id: 2 }])
  await Promise.all(Array.from({ length: 100 }, () => ensureRoleDocs(req)))
  expect(calls).toHaveLength(1)
  req.user = { id: 'b', roles: [2] }
  await ensureRoleDocs(req)
  expect(calls).toHaveLength(2)
  expect(req.user.roles).toEqual([{ id: 2 }])
})

test('a pending lookup cannot overwrite a role replacement or survive a failed read', async () => {
  const { req } = fakeReq({ id: 'a', roles: [1] }, [{ id: 1 }])
  const first = ensureRoleDocs(req)
  req.user.roles = [2]
  await expect(first).rejects.toThrow(/changed/)
  expect(req.user.roles).toEqual([2])
  const find = req.payload.find
  req.payload.find = async () => {
    throw new Error('unavailable')
  }
  await expect(ensureRoleDocs(req)).rejects.toThrow('unavailable')
  req.payload.find = find
  await ensureRoleDocs(req)
  expect(req.user.roles).toEqual([])
})

test('token grants do not survive a change of transaction on the same request', async () => {
  const token = { id: 'token', revokedAt: null as string | null }
  const { req, calls } = fakeReq(
    { id: 'token', collection: 'api-tokens', accessSuiteApiTokenPrincipal: true },
    [token]
  )
  const request = { ...req, transactionID: 'tx1' }
  await Promise.all([ensureRoleDocs(request), ensureRoleDocs(request)])
  expect(calls).toHaveLength(1)
  token.revokedAt = '2020-01-01T00:00:00Z'
  request.transactionID = 'tx2'
  await ensureRoleDocs(request)
  expect(request.user).toMatchObject({ isActive: false })
  expect(calls).toHaveLength(2)
})
