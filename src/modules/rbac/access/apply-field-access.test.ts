import { describe, expect, test } from 'bun:test'
import type { TextField } from 'payload'
import { BA_ADMIN_SESSION_CHANNEL } from '../../../better-auth/security/admin-session'
import { applyRbacFieldAccess } from './apply-field-access'

const editor = {
  isActive: true,
  authChannel: BA_ADMIN_SESSION_CHANNEL,
  roles: [
    {
      permissions: {
        collections: {
          pages: {
            read: true,
            update: true,
            fields: {
              title: { read: true, update: true },
              slug: { read: true, update: false },
            },
          },
        },
      },
    },
  ],
}

async function fieldUpdateAllowed(
  fields: TextField[],
  user: typeof editor | null,
  name: string
): Promise<boolean> {
  const wrapped = applyRbacFieldAccess({
    fields,
    kind: 'collections',
    slug: 'pages',
    packageOwned: false,
  }) as TextField[]
  const field = wrapped.find((f) => f.name === name)
  const access = field?.access?.update
  if (!access) return false
  return Boolean(await access({ req: { user } } as never))
}

describe('applyRbacFieldAccess', () => {
  test('denies field update when matrix marks update false', async () => {
    const fields: TextField[] = [
      { name: 'title', type: 'text' },
      { name: 'slug', type: 'text' },
    ]
    expect(await fieldUpdateAllowed(fields, editor, 'slug')).toBe(false)
  })

  test('allows field update when matrix grants update', async () => {
    const fields: TextField[] = [{ name: 'title', type: 'text' }]
    const wrapped = applyRbacFieldAccess({
      fields,
      kind: 'collections',
      slug: 'pages',
      packageOwned: false,
    }) as TextField[]
    const access = wrapped[0]?.access?.update
    expect(await access!({ req: { user: editor } } as never)).toBe(true)
  })

  test('inherits collection update when field row missing', async () => {
    const user = {
      ...editor,
      roles: [
        {
          permissions: {
            collections: {
              pages: { read: true, update: true },
            },
          },
        },
      ],
    }
    const fields: TextField[] = [{ name: 'body', type: 'text' }]
    expect(await fieldUpdateAllowed(fields, user as never, 'body')).toBe(true)
  })

  test('anonymous read without host field access retains the Payload default', async () => {
    const fields: TextField[] = [{ name: 'sanity', type: 'text' }]
    const wrapped = applyRbacFieldAccess({
      fields,
      kind: 'collections',
      slug: 'media',
      packageOwned: false,
    }) as TextField[]
    const access = wrapped[0]?.access?.read
    expect(await access!({ req: { user: null } } as never)).toBe(true)
  })

  test('anonymous uses host field access only', async () => {
    const fields: TextField[] = [
      {
        name: 'public',
        type: 'text',
        access: { update: () => true },
      },
    ]
    const wrapped = applyRbacFieldAccess({
      fields,
      kind: 'collections',
      slug: 'pages',
      packageOwned: false,
    }) as TextField[]
    const access = wrapped[0]?.access?.update
    expect(await access!({ req: { user: null } } as never)).toBe(true)
  })

  test('anonymous host field denial remains enforced', async () => {
    const fields: TextField[] = [
      {
        name: 'private',
        type: 'text',
        access: { read: () => false },
      },
    ]
    const wrapped = applyRbacFieldAccess({
      fields,
      kind: 'collections',
      slug: 'pages',
      packageOwned: false,
    }) as TextField[]
    const access = wrapped[0]?.access?.read
    expect(await access!({ req: { user: null } } as never)).toBe(false)
  })

  test('API token field grants use only the token permission matrix', async () => {
    const tokenUser = {
      id: 'token-1',
      collection: 'api-tokens',
      accessSuiteApiTokenPrincipal: true,
      isActive: true,
    }
    const fields = applyRbacFieldAccess({
      fields: [
        { name: 'title', type: 'text' },
        { name: 'secret', type: 'text' },
      ],
      kind: 'collections',
      slug: 'pages',
      packageOwned: false,
    }) as TextField[]
    const req = {
      user: tokenUser,
      payload: {
        find: async () => ({ docs: [] }),
        findByID: async () => ({
          permissions: {
            collections: {
              pages: {
                read: true,
                fields: { title: { read: true }, secret: { read: false } },
              },
            },
          },
          revokedAt: null,
          expiresAt: null,
        }),
      },
    }
    const titleRead = fields.find((field) => field.name === 'title')?.access?.read
    const secretRead = fields.find((field) => field.name === 'secret')?.access?.read
    expect(await titleRead!({ req } as never)).toBe(true)
    expect(await secretRead!({ req } as never)).toBe(false)
  })

  test('global field create requires global update (no entity create)', async () => {
    const user = {
      isActive: true,
      authChannel: BA_ADMIN_SESSION_CHANNEL,
      roles: [
        {
          permissions: {
            globals: {
              settings: {
                read: true,
                update: true,
                fields: { items: { create: true, read: true, update: true } },
              },
            },
          },
        },
      ],
    }
    const fields: TextField[] = [{ name: 'items', type: 'text' }]
    const wrapped = applyRbacFieldAccess({
      fields,
      kind: 'globals',
      slug: 'settings',
      packageOwned: false,
    }) as TextField[]
    const createAccess = wrapped[0]?.access?.create
    expect(await createAccess!({ req: { user } } as never)).toBe(true)

    const denied = {
      ...user,
      roles: [
        {
          permissions: {
            globals: {
              settings: {
                read: true,
                update: false,
                fields: { items: { create: true } },
              },
            },
          },
        },
      ],
    }
    expect(await createAccess!({ req: { user: denied } } as never)).toBe(false)
  })

  test('users self-read allows identity fields without users.read', async () => {
    const junior = {
      id: 'me',
      isActive: true,
      authChannel: BA_ADMIN_SESSION_CHANNEL,
      roles: [
        {
          permissions: {
            collections: {
              pages: { read: true },
            },
          },
        },
      ],
    }
    const fields: TextField[] = [
      { name: 'email', type: 'text' },
      { name: 'provisioningRequestHash', type: 'text' },
    ]
    const wrapped = applyRbacFieldAccess({
      fields,
      kind: 'collections',
      slug: 'users',
      usersSlug: 'users',
      packageOwned: true,
    }) as TextField[]
    const emailRead = wrapped.find((f) => f.name === 'email')?.access?.read
    const hashRead = wrapped.find((f) => f.name === 'provisioningRequestHash')?.access?.read
    expect(await emailRead!({ req: { user: junior }, id: 'me' } as never)).toBe(true)
    expect(await hashRead!({ req: { user: junior }, id: 'me' } as never)).toBe(false)
  })

  test('users self-read matches whole paths: nested host fields named like an allowed field are not self-readable', async () => {
    const junior = {
      id: 'me',
      isActive: true,
      authChannel: BA_ADMIN_SESSION_CHANNEL,
      roles: [{ permissions: { collections: { pages: { read: true } } } }],
    }
    const wrapped = applyRbacFieldAccess({
      fields: [
        { name: 'firstName', type: 'text' },
        {
          name: 'payroll',
          type: 'group',
          fields: [
            { name: 'roles', type: 'text' },
            { name: 'isActive', type: 'text' },
          ],
        },
      ],
      kind: 'collections',
      slug: 'users',
      usersSlug: 'users',
      packageOwned: true,
    }) as Array<{
      name: string
      access?: { read?: (args: never) => unknown }
      fields?: TextField[]
    }>
    const read = (f?: { access?: { read?: (args: never) => unknown } }) =>
      f!.access!.read!({ req: { user: junior }, id: 'me' } as never)
    expect(await read(wrapped.find((f) => f.name === 'firstName'))).toBe(true)
    const group = wrapped.find((f) => f.name === 'payroll')
    for (const nested of group?.fields ?? []) expect(await read(nested)).toBe(false)
  })
})

test('concurrent callbacks reuse the role read and union, while executing each native field policy', async () => {
  const { spyOn } = await import('bun:test')
  const grants = await import('../../../core/permissions/grant-leaves')
  const normalize = spyOn(grants, 'keepBooleanGrantLeaves')
  try {
    for (const count of [10, 50, 100]) {
      normalize.mockClear()
      let loads = 0
      let native = 0
      const req = {
        user: { id: 'editor', roles: [1, 2] },
        payload: {
          find: async () => {
            loads++
            return {
              docs: [
                { id: 1, permissions: { collections: { pages: { read: true } } } },
                { id: 2, permissions: { collections: { pages: { update: true } } } },
              ],
            }
          },
        },
      }
      const fields = applyRbacFieldAccess({
        kind: 'collections',
        slug: 'pages',
        packageOwned: false,
        fields: Array.from({ length: count }, (_, index) => ({
          type: 'text',
          name: `field${index}`,
          access: {
            read: () => {
              native++
              return index !== 0
            },
          },
        })),
      }) as TextField[]
      const decisions = await Promise.all(
        fields.map((field) => field.access!.read!({ req } as never))
      )
      expect(decisions.filter(Boolean)).toHaveLength(count - 1)
      expect(loads).toBe(1)
      expect(native).toBe(count)
      expect(normalize).toHaveBeenCalledTimes(1)
      await fields[0]!.access!.read!({ req: { ...req } } as never)
      expect(normalize).toHaveBeenCalledTimes(2)
    }
  } finally {
    normalize.mockRestore()
  }
})
