import { describe, expect, test } from 'bun:test'
import { buildPermissionCatalog } from '../../../core/rbac/permission-catalog'
import { createRolesCollection } from '../../rbac/collections/roles.collection'
import { createApiTokensCollection } from './api-tokens.collection'

const rootUser = {
  id: 'human-1',
  collection: 'users',
  isActive: true,
  provisioningStatus: 'none',
  email: 'admin@example.com',
  roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }],
}

function getCollection() {
  const collection = createApiTokensCollection({
    secret: 'test server secret',
    usersSlug: 'users',
    catalog: buildPermissionCatalog({
      collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
    }),
    register: [],
    excludedCollections: new Set(['users', 'roles', 'invitations', 'api-tokens']),
  })
  return { collection, hooks: collection.hooks! }
}

describe('api-tokens collection', () => {
  test('creates a non-auth machine principal collection without owners or role fields', () => {
    const { collection } = getCollection()
    const fieldNames = collection.fields?.flatMap((field) =>
      'name' in field && field.name ? [field.name] : []
    )
    expect(collection.slug).toBe('api-tokens')
    expect(collection.auth).toBeUndefined()
    expect(fieldNames).not.toContain('super-admin')
    expect(fieldNames).not.toContain('roles')
    expect(fieldNames).toContain('tokenDigest')
    expect(
      collection.fields?.find((field) => 'name' in field && field.name === 'tokenDigest')
    ).toMatchObject({
      unique: true,
      index: true,
    })
  })

  test('uses plain text for descriptions and includes the time in expiration', () => {
    const { collection } = getCollection()
    const fields = collection.fields.flatMap((field) =>
      field.type === 'row' ? field.fields : [field]
    )
    expect(fields.find((field) => 'name' in field && field.name === 'description')).toMatchObject({
      type: 'textarea',
    })
    expect(fields.find((field) => 'name' in field && field.name === 'expiresAt')).toMatchObject({
      type: 'date',
      admin: { date: { pickerAppearance: 'dayAndTime' } },
    })
  })

  test('assigns creator and digest server-side and discloses plaintext only on create response', async () => {
    const { hooks } = getCollection()
    const req = {
      user: rootUser,
      context: { accessSuiteApiTokenIssue: true },
      payload: { findByID: async () => rootUser },
    }
    const input = { name: 'worker', permissions: { collections: { posts: { read: true } } } }
    const beforeValidate = hooks.beforeValidate![0] as (args: unknown) => unknown
    const beforeChange = hooks.beforeChange![0] as (args: unknown) => Promise<unknown>
    const afterChange = hooks.afterChange![0] as (args: unknown) => unknown
    const validated = beforeValidate({ data: input, operation: 'create', originalDoc: {}, req })
    const data = await beforeChange({ data: validated, operation: 'create', originalDoc: {}, req })
    const stored = data as Record<string, unknown>
    expect(stored).toMatchObject({ createdBy: 'human-1', createdByLabel: 'admin@example.com' })
    expect(stored.tokenDigest).toMatch(/^[a-f0-9]{64}$/)
    expect(stored).not.toHaveProperty('super-admin')
    expect(stored).not.toHaveProperty('roles')
    expect(stored).not.toHaveProperty('token')
    const response = afterChange({ doc: { id: 1, ...stored }, operation: 'create', req }) as Record<
      string,
      unknown
    >
    expect(response.createdApiToken).toMatch(/^pas_[A-Za-z0-9_-]{43}$/)
    expect(req.context).toEqual({ accessSuiteApiTokenIssue: true })
  })

  test('issues tokens to humans with no-store headers and one-time response disclosure', async () => {
    const { collection } = getCollection()
    const handler = collection.endpoints?.[0]?.handler as (req: never) => Promise<Response>
    const req = Object.assign(
      new Request('http://accessSuite.test/api/api-tokens/issue', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'worker' }),
      }),
      {
        user: rootUser,
        context: {},
        payload: {
          create: async () => ({
            id: 'token-1',
            createdApiToken: 'pas_once',
            tokenDigest: 'digest-only',
          }),
        },
      }
    )
    const response = await handler(req as never)
    const body = (await response.json()) as Record<string, unknown>
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(body.token).toBe('pas_once')
    expect(body.doc).toEqual({ id: 'token-1' })
    expect(JSON.stringify(body)).not.toContain('digest-only')
  })

  test('checks API token grants against the current persisted actor, not a stale SuperAdmin snapshot', async () => {
    const { hooks } = getCollection()
    const beforeChange = hooks.beforeChange![0] as (args: unknown) => Promise<unknown>
    const staleSuperAdmin = { ...rootUser, authChannel: 'ba-admin-session' }
    const currentEditor = {
      ...staleSuperAdmin,
      roles: [
        {
          name: 'Editor',
          permissions: { collections: { posts: { read: false } }, globals: {}, register: {} },
        },
      ],
    }
    const req = {
      user: staleSuperAdmin,
      context: { accessSuiteApiTokenIssue: true },
      payload: { findByID: async () => currentEditor },
    }

    await expect(
      beforeChange({
        data: { name: 'worker', permissions: { collections: { posts: { read: true } } } },
        operation: 'create',
        originalDoc: {},
        req,
      })
    ).rejects.toThrow('Cannot give an API token permissions beyond your own')
  })

  test('rejects anonymous token issuance', async () => {
    const { collection } = getCollection()
    const handler = collection.endpoints?.[0]?.handler as (req: never) => Promise<Response>
    const req = Object.assign(new Request('http://accessSuite.test/api/api-tokens/issue'), {
      user: null,
      context: {},
      payload: {},
    })
    expect((await handler(req as never)).status).toBe(403)
  })

  test('strips the digest and derives status on reads', () => {
    const { hooks } = getCollection()
    const afterRead = hooks.afterRead![0] as (args: unknown) => Record<string, unknown>
    const result = afterRead({
      doc: { id: 1, tokenDigest: 'secret-digest', revokedAt: null, expiresAt: null },
    })
    expect(result).not.toHaveProperty('tokenDigest')
    expect(result.status).toBe('active')
  })

  test('makes expiration immutable and blocks active-token deletion', async () => {
    const { hooks } = getCollection()
    const beforeValidate = hooks.beforeValidate![0] as (args: unknown) => unknown
    const req = {
      user: rootUser,
      context: {},
      payload: { findByID: async () => rootUser },
    }
    expect(() =>
      beforeValidate({
        data: { expiresAt: '2028-01-01T00:00:00.000Z' },
        operation: 'update',
        originalDoc: { expiresAt: '2027-01-01T00:00:00.000Z', revokedAt: null },
        req,
      })
    ).toThrow('API token expiration cannot be changed')
    const beforeDelete = hooks.beforeDelete![0] as (args: unknown) => Promise<void>
    await expect(
      beforeDelete({
        id: 1,
        req: { payload: { findByID: async () => ({ expiresAt: null, revokedAt: null }) } },
      })
    ).rejects.toThrow('Revoke or expire the API token before deleting it')
  })

  test('permanently revokes an active token and records the human actor', async () => {
    const { hooks } = getCollection()
    const beforeChange = hooks.beforeChange![0] as (
      args: unknown
    ) => Promise<Record<string, unknown>>
    const result = await beforeChange({
      data: { revoke: true },
      operation: 'update',
      originalDoc: {
        permissions: { collections: { posts: { read: true } } },
        revokedAt: null,
        revokedByLabel: null,
      },
      req: { user: rootUser, context: {}, payload: { findByID: async () => rootUser } },
    })
    expect(result.revokedAt).toBeInstanceOf(Date)
    expect(result.revokedByLabel).toBe('admin@example.com')
    expect(result).not.toHaveProperty('revoke')
  })

  test('the API token permissions matrix carries the same registered models, categories and overrides as Roles', () => {
    const register = [
      {
        id: 'scheduled-events',
        label: 'Scheduled Events',
        path: '/scheduled-events',
        category: 'custom',
      },
    ] as never
    const categories = [{ id: 'custom', title: 'Custom' }] as never
    const overrides = { 'scheduled-events': { category: 'custom', order: 1 } } as never
    const tokens = createApiTokensCollection({
      secret: 'test server secret',
      usersSlug: 'users',
      catalog: buildPermissionCatalog({
        collections: [
          { slug: 'posts', fields: [{ name: 'title', type: 'text' }] },
          { slug: 'private-posts', access: { read: () => false }, fields: [] },
        ],
        globals: [{ slug: 'settings', fields: [{ name: 'notes', access: { read: () => false } }] }],
        models: register,
      }),
      register,
      categories,
      resourceOverrides: overrides,
      excludedCollections: new Set(['users', 'roles', 'invitations', 'api-tokens']),
    })
    const roles = createRolesCollection(register, categories, overrides)
    const custom = (fields: unknown[] | undefined) =>
      (fields ?? []).flatMap((f) =>
        f && typeof f === 'object' && 'name' in f && f.name === 'permissions'
          ? [(f as { admin?: { custom?: Record<string, unknown> } }).admin?.custom]
          : []
      )[0] as Record<string, unknown>
    const tokenCustom = custom(tokens.fields)
    const roleCustom = custom(roles.fields)
    expect(tokenCustom.rbacRegisterItems).toEqual(roleCustom.rbacRegisterItems)
    expect(tokenCustom.rbacMatrixCategories).toEqual(roleCustom.rbacMatrixCategories)
    expect(tokenCustom.rbacResourceOverrides).toEqual(roleCustom.rbacResourceOverrides)
    expect(tokenCustom.rbacTokenCreationExclusions).toEqual({
      collections: ['private-posts'],
      globals: ['settings'],
    })
  })
})
