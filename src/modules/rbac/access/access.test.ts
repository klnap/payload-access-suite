import { describe, expect, test } from 'bun:test'
import { BA_ADMIN_SESSION_CHANNEL } from '../../../better-auth/security/admin-session'
import {
  canAccessAdmin,
  canAccessPermissionModel,
  canAccessPermissionModelField,
  effectiveIsSuperAdmin,
  effectivePermissions,
  pluginCollectionPermission,
  pluginGlobalPermission,
  wrapGlobalAccess,
  wrapModelAccess,
} from './can'

const editor = {
  isActive: true,
  authChannel: BA_ADMIN_SESSION_CHANNEL,
  roles: [
    {
      name: 'Editor',
      permissions: {
        collections: {
          projects: {
            create: true,
            read: true,
            update: true,
            delete: true,
            publish: true,
          },
        },
        globals: {
          'home-page': { read: true },
        },
      },
    },
  ],
}

const root = {
  isActive: true,
  authChannel: BA_ADMIN_SESSION_CHANNEL,
  roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }],
}

describe('effectivePermissions / effectiveIsSuperAdmin', () => {
  test('the protected SuperAdmin identity has an empty permission matrix', () => {
    expect(effectiveIsSuperAdmin(root)).toBe(true)
    expect(effectivePermissions(root)).toEqual({
      collections: {},
      globals: {},
      register: {},
    })
  })

  test('a name or unpopulated role id does not convey system authority', () => {
    expect(effectiveIsSuperAdmin({ roles: ['super-admin', { name: 'Super Admin' }] })).toBe(false)
  })

  test('unions permissions across roles (shallow)', () => {
    const multi = {
      isActive: true,
      roles: [
        {
          permissions: {
            collections: { projects: { read: true } },
            register: { 'scheduled-events': { read: true } },
          },
        },
        {
          permissions: {
            collections: { media: { read: true, update: true } },
            globals: { 'about-page': { update: true } },
            register: { reports: { read: true } },
          },
        },
      ],
    }
    const perms = effectivePermissions(multi as never)
    expect(perms?.collections?.projects).toEqual({ read: true })
    expect(perms?.collections?.media).toEqual({ read: true, update: true })
    expect(perms?.globals?.['about-page']).toEqual({ update: true })
    expect(perms?.register?.['scheduled-events']).toEqual({ read: true })
    expect(perms?.register?.reports).toEqual({ read: true })
  })

  test('no roles ⇒ null permissions', () => {
    expect(effectivePermissions({ isActive: true, roles: [] })).toBeNull()
    expect(effectivePermissions(null)).toBeNull()
  })
})

describe('API token principals', () => {
  const rootRole = {
    name: 'Super Admin',
    pasSystemRole: 'super-admin',
    permissions: { collections: {}, globals: {}, register: {} },
  }

  test('an API Token never gets SuperAdmin authority, whatever it carries', () => {
    const token = {
      collection: 'api-tokens',
      accessSuiteApiTokenPrincipal: true,
      isActive: true,
      roles: [rootRole],
    }
    expect(effectiveIsSuperAdmin(token)).toBe(false)
  })

  test('the protected role makes a human principal SuperAdmin', () => {
    expect(effectiveIsSuperAdmin({ collection: 'users', isActive: true, roles: [rootRole] })).toBe(
      true
    )
  })

  test('a token has only its explicit matrix grants, and roles are ignored', () => {
    const token = {
      collection: 'api-tokens',
      accessSuiteApiTokenPrincipal: true,
      isActive: true,
      permissions: { collections: { posts: { read: true } }, globals: {}, register: {} },
      roles: [{ name: 'Wide', permissions: { collections: { posts: { update: true } } } }],
    }
    expect(pluginCollectionPermission(token, 'posts', 'read')).toBe(true)
    expect(pluginCollectionPermission(token, 'posts', 'update')).toBe(false)
  })

  test('inactive, rejected, and unmarked token principals deny grants', () => {
    const token = {
      collection: 'api-tokens',
      accessSuiteApiTokenPrincipal: true,
      isActive: true,
      permissions: { collections: { posts: { read: true } } },
    }
    expect(pluginCollectionPermission({ ...token, isActive: false }, 'posts', 'read')).toBe(false)
    expect(
      pluginCollectionPermission({ ...token, accessSuiteApiTokenRejected: true }, 'posts', 'read')
    ).toBe(false)
    expect(
      pluginCollectionPermission({ ...token, accessSuiteApiTokenPrincipal: false }, 'posts', 'read')
    ).toBe(false)
  })
})

describe('pluginCollectionPermission', () => {
  test('Editor: projects yes, media no', () => {
    expect(pluginCollectionPermission(editor, 'projects', 'read')).toBe(true)
    expect(pluginCollectionPermission(editor, 'media', 'read')).toBe(false)
    expect(pluginCollectionPermission(editor, 'projects', 'create')).toBe(true)
  })

  test('unlock follows update; readVersions follows read', () => {
    expect(pluginCollectionPermission(editor, 'projects', 'unlock')).toBe(true)
    expect(pluginCollectionPermission(editor, 'projects', 'readVersions')).toBe(true)
    expect(pluginCollectionPermission(editor, 'media', 'unlock')).toBe(false)
    expect(pluginCollectionPermission(editor, 'media', 'readVersions')).toBe(false)
  })

  test('inactive / provisioning DENY', () => {
    expect(pluginCollectionPermission({ ...editor, isActive: false }, 'projects', 'read')).toBe(
      false
    )
    expect(
      pluginCollectionPermission(
        { ...editor, provisioningStatus: 'provisioning' },
        'projects',
        'read'
      )
    ).toBe(false)
  })

  test('SuperAdmin bypasses the Access Suite collection matrix', () => {
    expect(pluginCollectionPermission(root, 'roles', 'delete')).toBe(true)
    expect(pluginCollectionPermission(root, 'users', 'read')).toBe(true)
  })
})

describe('pluginGlobalPermission', () => {
  test('Editor: home-page read yes, update no; other global no', () => {
    expect(pluginGlobalPermission(editor, 'home-page', 'read')).toBe(true)
    expect(pluginGlobalPermission(editor, 'home-page', 'update')).toBe(false)
    expect(pluginGlobalPermission(editor, 'about-page', 'read')).toBe(false)
  })

  test('readVersions follows read', () => {
    expect(pluginGlobalPermission(editor, 'home-page', 'readVersions')).toBe(true)
    expect(pluginGlobalPermission(editor, 'about-page', 'readVersions')).toBe(false)
  })
})

describe('wrapModelAccess host content', () => {
  test('anonymous uses hostOnly (token path)', async () => {
    const access = wrapModelAccess({
      collection: 'media',
      op: 'read',
      packageOwned: false,
      hostAccess: () => true,
    })
    expect(await access({ req: { user: null } } as never)).toBe(true)
  })

  test('anonymous without hostAccess DENY', async () => {
    const access = wrapModelAccess({
      collection: 'media',
      op: 'read',
      packageOwned: false,
    })
    expect(await access({ req: { user: null } } as never)).toBe(false)
  })

  test('Editor ∩ host false = false even with collection perm', async () => {
    const access = wrapModelAccess({
      collection: 'projects',
      op: 'read',
      packageOwned: false,
      hostAccess: () => false,
    })
    expect(await access({ req: { user: editor } } as never)).toBe(false)
  })

  test('update without publish flag OK; publishSpecificLocale requires publish grant', async () => {
    const draftOnly = {
      isActive: true,
      authChannel: BA_ADMIN_SESSION_CHANNEL,
      roles: [
        {
          name: 'Draft editor',
          permissions: {
            collections: { projects: { read: true, update: true } },
          },
        },
      ],
    }
    const access = wrapModelAccess({
      collection: 'projects',
      op: 'update',
      packageOwned: false,
    })
    expect(await access({ req: { user: draftOnly, query: {} } } as never)).toBe(true)
    expect(
      await access({
        req: { user: draftOnly, query: { publishSpecificLocale: 'pl' } },
      } as never)
    ).toBe(false)
    expect(
      await access({
        req: { user: editor, query: { publishSpecificLocale: 'pl' } },
      } as never)
    ).toBe(true)
    expect(
      await access({
        req: { user: draftOnly, query: {} },
        data: { _status: 'published' },
      } as never)
    ).toBe(false)
    // The `draft` query flag must not exempt a write that sets `_status: 'published'`:
    // Payload writes the live row in that case, so it is a publish.
    for (const draft of [true, 'true']) {
      expect(
        await access({
          req: { user: draftOnly, query: { draft } },
          data: { _status: 'published' },
        } as never)
      ).toBe(false)
      expect(
        await access({
          req: { user: editor, query: { draft } },
          data: { _status: 'published' },
        } as never)
      ).toBe(true)
      // Admin Save Draft and autosave send `_status: 'draft'`: a draft save stays allowed.
      expect(
        await access({
          req: { user: draftOnly, query: { draft } },
          data: { _status: 'draft' },
        } as never)
      ).toBe(true)
    }
  })

  test('create that sets _status published requires the publish grant', async () => {
    const creator = {
      isActive: true,
      authChannel: BA_ADMIN_SESSION_CHANNEL,
      roles: [
        {
          name: 'Creator',
          permissions: { collections: { projects: { read: true, create: true } } },
        },
      ],
    }
    const access = wrapModelAccess({ collection: 'projects', op: 'create', packageOwned: false })
    expect(await access({ req: { user: creator, query: {} } } as never)).toBe(true)
    expect(
      await access({ req: { user: creator, query: {} }, data: { _status: 'draft' } } as never)
    ).toBe(true)
    expect(
      await access({ req: { user: creator, query: {} }, data: { _status: 'published' } } as never)
    ).toBe(false)
    expect(
      await access({
        req: { user: creator, query: { draft: true } },
        data: { _status: 'published' },
      } as never)
    ).toBe(false)
    expect(
      await access({ req: { user: editor, query: {} }, data: { _status: 'published' } } as never)
    ).toBe(true)
  })

  test('human RBAC grant preserves host Where restrictions', async () => {
    const hostWhere = { tenantId: { equals: 'tenant-1' } }
    const access = wrapGlobalAccess({
      global: 'home-page',
      op: 'read',
      hostAccess: () => hostWhere,
    })
    expect(await access({ req: { user: editor } } as never)).toEqual(hostWhere)
  })

  test('ALLOW when global perm + host true', async () => {
    const access = wrapGlobalAccess({
      global: 'home-page',
      op: 'read',
      hostAccess: () => true,
    })
    expect(await access({ req: { user: editor } } as never)).toBe(true)
  })

  test('DENY when missing global perm even if host true', async () => {
    const access = wrapGlobalAccess({
      global: 'about-page',
      op: 'read',
      hostAccess: () => true,
    })
    expect(await access({ req: { user: editor } } as never)).toBe(false)
  })

  test('update publish mutation requires globals.publish grant', async () => {
    const draftOnly = {
      isActive: true,
      authChannel: BA_ADMIN_SESSION_CHANNEL,
      roles: [
        {
          name: 'Global draft',
          permissions: {
            globals: { 'home-page': { read: true, update: true } },
          },
        },
      ],
    }
    const withPublish = {
      isActive: true,
      authChannel: BA_ADMIN_SESSION_CHANNEL,
      roles: [
        {
          name: 'Global publisher',
          permissions: {
            globals: { 'home-page': { read: true, update: true, publish: true } },
          },
        },
      ],
    }
    const access = wrapGlobalAccess({
      global: 'home-page',
      op: 'update',
    })
    expect(await access({ req: { user: draftOnly, query: {} } } as never)).toBe(true)
    expect(
      await access({
        req: { user: draftOnly, query: { publishSpecificLocale: 'pl' } },
      } as never)
    ).toBe(false)
    expect(
      await access({
        req: { user: withPublish, query: { publishSpecificLocale: 'pl' } },
      } as never)
    ).toBe(true)
    // `draft=true` does not exempt a published write on globals either.
    expect(
      await access({
        req: { user: draftOnly, query: { draft: true } },
        data: { _status: 'published' },
      } as never)
    ).toBe(false)
    expect(
      await access({
        req: { user: withPublish, query: { draft: true } },
        data: { _status: 'published' },
      } as never)
    ).toBe(true)
    expect(
      await access({
        req: { user: draftOnly, query: { draft: true } },
        data: { _status: 'draft' },
      } as never)
    ).toBe(true)
  })
})

describe('canAccessAdmin edges', () => {
  test('provisioning human DENY panel', () => {
    expect(
      canAccessAdmin({
        isActive: true,
        authChannel: BA_ADMIN_SESSION_CHANNEL,
        provisioningStatus: 'deleting',
        roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }],
      })
    ).toBe(false)
  })

  test('inactive DENY', () => {
    expect(
      canAccessAdmin({
        isActive: false,
        authChannel: BA_ADMIN_SESSION_CHANNEL,
        roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }],
      })
    ).toBe(false)
  })
})

describe('canAccessPermissionModel', () => {
  test('root always allowed', () => {
    expect(canAccessPermissionModel(root, 'scheduled-events')).toBe(true)
  })

  test('requires permissions.register[id].read', () => {
    const withView = {
      isActive: true,
      roles: [
        {
          permissions: {
            register: { 'scheduled-events': { read: true } },
          },
        },
      ],
    }
    expect(canAccessPermissionModel(withView as never, 'scheduled-events')).toBe(true)
    expect(canAccessPermissionModel(withView as never, 'other')).toBe(false)
    expect(canAccessPermissionModel(editor, 'scheduled-events')).toBe(false)
  })

  test('checks arbitrary register op', () => {
    const withManage = {
      roles: [
        {
          permissions: {
            register: { queue: { read: true, manage: true } },
          },
        },
      ],
    }
    expect(canAccessPermissionModel(withManage as never, 'queue', 'manage')).toBe(true)
    expect(canAccessPermissionModel(withManage as never, 'queue', 'publish')).toBe(false)
  })

  test('canAccessPermissionModelField requires parent + field flag', () => {
    const user = {
      roles: [
        {
          permissions: {
            register: {
              app: {
                read: true,
                fields: { settings: { read: true, update: false } },
              },
            },
          },
        },
      ],
    }
    expect(canAccessPermissionModelField(user as never, 'app', 'settings', 'read')).toBe(true)
    expect(canAccessPermissionModelField(user as never, 'app', 'settings', 'update')).toBe(false)
    expect(canAccessPermissionModelField(user as never, 'app', 'other', 'read')).toBe(false)
  })
})

test('request reuse never caches native constraints or trusts a changed grant', async () => {
  const flags = { read: true }
  const user = { roles: [{ permissions: { collections: { pages: flags } } }] }
  const req = { user, transactionID: 'first' }
  let calls = 0
  const read = wrapModelAccess({
    collection: 'pages',
    op: 'read',
    hostAccess: ({ id }) => {
      calls++
      return { id: { equals: id } }
    },
  })
  const check = (id: string) => read({ req, id } as never)
  expect(await check('a')).toEqual({ id: { equals: 'a' } })
  expect(await check('b')).toEqual({ id: { equals: 'b' } })
  flags.read = false
  expect(await check('b')).toBe(false)
  req.transactionID = 'second'
  expect(await check('a')).toBe(false)
  req.user = { roles: [{ permissions: { collections: { pages: { read: true } } } }] }
  expect(await check('c')).toEqual({ id: { equals: 'c' } })
  expect(calls).toBe(5)
})
