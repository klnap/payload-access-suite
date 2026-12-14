import { describe, expect, mock, test } from 'bun:test'
import type { CollectionConfig } from 'payload'
import { setRegisteredHost } from '../../../payload/context/host-registry'
import { supersedePendingInvitationsForUser } from '../../invitations/index'
import { patchOwnedUsersCollection } from './patch-owned-users-collection'

const noopAuth = () => ({})

describe('patchOwnedUsersCollection', () => {
  test('rejects a host-defined session generation marker', () => {
    expect(() =>
      patchOwnedUsersCollection(
        {
          slug: 'users',
          fields: [{ name: 'pasSessionGeneration', type: 'text' }],
        },
        {
          usersSlug: 'users',
          loginFlags: {
            emailAndPassword: true,
            loginOtp: false,
          },
          getAuth: noopAuth,
        }
      )
    ).toThrow('users field "pasSessionGeneration" is reserved')
  })
  test('adds plugin-owned fields and denies stock create', () => {
    const base: CollectionConfig = {
      slug: 'users',
      admin: { components: { Description: 'HostDescription' } },
      fields: [{ name: 'email', type: 'email' }],
    }
    const patched = patchOwnedUsersCollection(base, {
      usersSlug: 'users',
      loginFlags: {
        emailAndPassword: true,
        loginOtp: false,
      },
      getAuth: noopAuth,
    })
    const names = patched.fields?.flatMap((f) => ('name' in f ? [f.name] : [])) ?? []
    expect(names).toContain('roles')
    expect(names).toContain('firstName')
    expect(names).toContain('lastName')
    expect(names).not.toContain('fullName')
    expect(names).toContain('pasSessionGeneration')
    expect(patched.trash).toBe(false)
    expect(patched.disableBulkDelete).toBe(true)
    expect(patched.access?.create?.({ req: {} as never })).toBe(false)
    expect(patched.admin?.group).toBe('Access')
    expect(patched.admin?.components?.Description).toBe('HostDescription')
    expect(patched.admin?.components?.views?.list?.Component).toBe(
      '@klnap/payload-access-suite/client#RoleUsersDrawerListView'
    )
  })

  test('places the API token strategy before Better Auth to prevent Bearer fallback', () => {
    const patched = patchOwnedUsersCollection(
      { slug: 'users', fields: [{ name: 'email', type: 'email' }] },
      {
        usersSlug: 'users',
        loginFlags: {
          emailAndPassword: true,
          loginOtp: false,
        },
        getAuth: noopAuth,
        apiTokenSecret: 'test secret',
      }
    )
    expect(patched.auth?.strategies?.map((strategy) => strategy.name)).toEqual([
      'access-suite-api-token',
      'better-auth',
    ])
  })

  test('preserves a host Users list view override', () => {
    const patched = patchOwnedUsersCollection(
      {
        slug: 'users',
        admin: {
          components: {
            views: { list: { Component: 'HostUsersList' } },
          },
        },
        fields: [{ name: 'email', type: 'email' }],
      },
      {
        usersSlug: 'users',
        loginFlags: {
          emailAndPassword: true,
          loginOtp: false,
        },
        getAuth: noopAuth,
      }
    )

    expect(patched.admin?.components?.views?.list?.Component).toBe('HostUsersList')
  })

  test('loads newly assigned roles with request context and rejects roles above the caller ceiling', async () => {
    const patched = patchOwnedUsersCollection(
      { slug: 'users', fields: [{ name: 'email', type: 'email' }] },
      {
        usersSlug: 'users',
        loginFlags: {
          emailAndPassword: true,
          loginOtp: false,
        },
        getAuth: noopAuth,
      }
    )
    const req = {
      user: {
        roles: [
          {
            name: 'Editor',
            permissions: {
              collections: {
                users: { read: true },
                projects: { read: true },
              },
            },
          },
        ],
      },
      context: {},
      payload: {
        findByID: mock(async () => ({
          id: 'senior-role',
          name: 'Senior',
          permissions: { collections: { secrets: { delete: true } } },
        })),
      },
    }
    const beforeChange = patched.hooks?.beforeChange
    const hook = Array.isArray(beforeChange) ? beforeChange.at(-2) : undefined

    expect(hook).toBeTypeOf('function')
    await expect(
      hook!({
        operation: 'update',
        data: { roles: ['senior-role'] },
        originalDoc: { roles: [], provisioningStatus: 'none' },
        req,
      } as never)
    ).rejects.toMatchObject({ status: 403 })
    expect(req.payload.findByID).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'roles',
        id: 'senior-role',
        overrideAccess: true,
        req,
      })
    )
  })

  test('does not allow a role lookup failure to bypass assignment checks', async () => {
    const patched = patchOwnedUsersCollection(
      { slug: 'users', fields: [{ name: 'email', type: 'email' }] },
      {
        usersSlug: 'users',
        loginFlags: {
          emailAndPassword: true,
          loginOtp: false,
        },
        getAuth: noopAuth,
      }
    )
    const req = {
      user: {
        roles: [
          {
            name: 'Editor',
            permissions: {
              collections: {
                users: { read: true },
                projects: { read: true },
              },
            },
          },
        ],
      },
      context: {},
      payload: {
        findByID: async () => {
          throw new Error('role store unavailable')
        },
      },
    }
    const beforeChange = patched.hooks?.beforeChange
    const hook = Array.isArray(beforeChange) ? beforeChange.at(-2) : undefined

    await expect(
      hook!({
        operation: 'update',
        data: { roles: ['senior-role'] },
        originalDoc: { roles: [], provisioningStatus: 'none' },
        req,
      } as never)
    ).rejects.toThrow('role store unavailable')
  })

  const revokeAllSessions = mock(async () => {})
  const supersedeInvitations = mock(async () => {})
  const accessSuiteOptions = {
    usersSlug: 'users',
    loginFlags: { emailAndPassword: true, loginOtp: false },
    getAuth: noopAuth,
    revokeAllSessions,
    supersedeInvitations,
  }
  const editorRole = {
    name: 'Editor',
    permissions: { collections: { users: { read: true }, projects: { read: true } } },
  }

  test('stock delete refuses a provisioning or deleting user', async () => {
    const patched = patchOwnedUsersCollection({ slug: 'users', fields: [] }, accessSuiteOptions)
    const hook = patched.hooks?.beforeDelete?.at(-1) as never as (args: unknown) => Promise<void>
    for (const provisioningStatus of ['provisioning', 'deleting']) {
      const payload = {
        findByID: mock(async () => ({ id: 'u1', roles: [editorRole], provisioningStatus })),
        find: mock(async () => ({ docs: [] })),
      }
      await expect(hook({ id: 'u1', req: { payload } })).rejects.toMatchObject({ status: 409 })
    }
  })

  test('stock delete supersedes pending invitations of the user before deleting', async () => {
    const payload = {
      findByID: mock(async (args: { collection: string }) =>
        args.collection === 'invitations'
          ? { id: 'inv1', status: 'pending', version: 1 }
          : { id: 'u1', email: 'a@example.test', roles: [editorRole], provisioningStatus: 'none' }
      ),
      find: mock(async (args: { collection: string }) =>
        args.collection === 'invitations'
          ? { docs: [{ id: 'inv1', status: 'pending' }] }
          : { docs: [] }
      ),
      update: mock(async () => ({})),
      delete: mock(async () => ({ docs: [] })),
      collections: { 'pas-sessions': {}, 'pas-accounts': {} },
    }
    const host = { getPayload: async () => payload }
    setRegisteredHost(payload as never, host as never)
    const patched = patchOwnedUsersCollection(
      { slug: 'users', fields: [] },
      {
        ...accessSuiteOptions,
        supersedeInvitations: (_payload, userId) =>
          supersedePendingInvitationsForUser(host as never, userId),
      }
    )
    const hook = patched.hooks?.beforeDelete?.at(-1) as never as (args: unknown) => Promise<void>
    await hook({ id: 'u1', req: { payload } })

    // Sessions and credentials go with the user; collections the host does not have are skipped.
    expect(payload.delete).toHaveBeenCalledTimes(2)
    expect(payload.delete).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'pas-sessions',
        where: { userId: { equals: 'u1' } },
      })
    )

    expect(payload.find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'invitations',
        where: {
          and: [{ userId: { equals: 'u1' } }, { status: { equals: 'pending' } }],
        },
      })
    )
    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'invitations',
        id: 'inv1',
        data: {
          status: 'superseded',
          version: 2,
          activeUserId: null,
          terminalReason: 'user-deleted',
        },
      })
    )
  })

  test('users list hides a multi-role SuperAdmin holder by user id, not per role row', async () => {
    const patched = patchOwnedUsersCollection({ slug: 'users', fields: [] }, accessSuiteOptions)
    const read = patched.access?.read as never as (ctx: unknown) => Promise<unknown>
    const payload = {
      find: mock(async ({ collection }: { collection: string }) =>
        collection === 'users'
          ? { docs: [{ id: 'u-root' }], hasNextPage: false }
          : {
              docs: [
                {
                  id: 'super-admin',
                  name: 'Super Admin',
                  pasSystemRole: 'super-admin',
                  permissions: {},
                },
                { id: 'editor', ...editorRole },
              ],
              hasNextPage: false,
            }
      ),
      logger: { error: mock(() => {}) },
    }
    const result = await read({
      id: undefined,
      req: {
        user: { type: 'human', authChannel: 'ba-admin-session', roles: [editorRole] },
        payload,
        context: {},
      },
    })

    expect(payload.find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'users',
        where: { roles: { in: ['super-admin'] } },
        pagination: false,
      })
    )
    expect(JSON.stringify(result)).toContain('"id":{"not_in":["u-root"]}')
    expect(JSON.stringify(result)).not.toContain('"roles"')
  })

  test('revokes sessions when a user is deactivated, not when reactivated', async () => {
    const revokeAllUserSessions = mock(async () => {})
    const patchedWithRevocation = patchOwnedUsersCollection(
      { slug: 'users', fields: [] },
      { ...accessSuiteOptions, revokeAllSessions: revokeAllUserSessions }
    )
    const revokeHook = patchedWithRevocation.hooks?.afterChange?.at(-1) as never as (
      args: unknown
    ) => Promise<void>
    const req = { payload: {} }

    await revokeHook({
      operation: 'update',
      doc: { id: 'u1', isActive: false },
      previousDoc: { id: 'u1', isActive: true },
      req,
    })
    expect(revokeAllUserSessions).toHaveBeenCalledWith(req.payload, 'u1')

    revokeAllUserSessions.mockClear()
    await revokeHook({
      operation: 'update',
      doc: { id: 'u1', isActive: true },
      previousDoc: { id: 'u1', isActive: false },
      req,
    })
    expect(revokeAllUserSessions).not.toHaveBeenCalled()
  })

  test('rotates the session generation on a normal deactivation', async () => {
    const patched = patchOwnedUsersCollection({ slug: 'users', fields: [] }, accessSuiteOptions)
    const hook = patched.hooks?.beforeChange?.at(-2) as never as (args: unknown) => Promise<{
      pasSessionGeneration?: string
    }>
    const data = await hook({
      operation: 'update',
      data: { isActive: false, pasSessionGeneration: 'forged' },
      originalDoc: { isActive: true, pasSessionGeneration: 'old' },
      req: { context: {}, user: null },
    })
    expect(data.pasSessionGeneration).not.toBe('old')
    expect(data.pasSessionGeneration).not.toBe('forged')
    expect(data.pasSessionGeneration).toBeTruthy()
  })
})
