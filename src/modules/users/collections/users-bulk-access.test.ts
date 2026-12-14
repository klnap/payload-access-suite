import { describe, expect, test } from 'bun:test'
import { BA_ADMIN_SESSION_CHANNEL } from '../../../better-auth/security/admin-session'
import { patchOwnedUsersCollection } from './patch-owned-users-collection'

describe('users access — bulk update/delete', () => {
  test('update without id is denied (blocks bulk SuperAdmin demotion)', async () => {
    const users = patchOwnedUsersCollection(
      {
        slug: 'users',
        fields: [{ name: 'email', type: 'email' }],
        access: {},
      } as never,
      {
        usersSlug: 'users',
        loginFlags: { emailAndPassword: true },
      }
    )
    const update = users.access?.update
    expect(update).toBeTypeOf('function')
    const result = await update!({
      id: undefined,
      req: {
        user: {
          id: 'admin-1',
          type: 'human',
          isActive: true,
          provisioningStatus: 'none',
          authChannel: BA_ADMIN_SESSION_CHANNEL,
          roles: [
            {
              name: 'Editor',
              permissions: { collections: { users: { update: true, read: true } } },
            },
          ],
        },
      },
    } as never)
    expect(result).toBe(false)
  })

  test('delete without id follows users.delete grant (UI probe; bulk blocked by disableBulkDelete)', async () => {
    const users = patchOwnedUsersCollection(
      {
        slug: 'users',
        fields: [{ name: 'email', type: 'email' }],
        access: {},
      } as never,
      {
        usersSlug: 'users',
        loginFlags: { emailAndPassword: true },
      }
    )
    expect(users.disableBulkDelete).toBe(true)
    const del = users.access?.delete
    expect(del).toBeTypeOf('function')
    const allowed = await del!({
      id: undefined,
      req: {
        user: {
          id: 'admin-1',
          type: 'human',
          isActive: true,
          provisioningStatus: 'none',
          authChannel: BA_ADMIN_SESSION_CHANNEL,
          roles: [
            {
              name: 'Editor',
              permissions: { collections: { users: { delete: true, read: true } } },
            },
          ],
        },
      },
    } as never)
    expect(allowed).toBe(true)

    const denied = await del!({
      id: undefined,
      req: {
        user: {
          id: 'admin-1',
          type: 'human',
          isActive: true,
          provisioningStatus: 'none',
          authChannel: BA_ADMIN_SESSION_CHANNEL,
          roles: [
            {
              name: 'Editor',
              permissions: { collections: { users: { read: true, update: true } } },
            },
          ],
        },
      },
    } as never)
    expect(denied).toBe(false)
  })

  test('delete of lower-ceiling target is allowed; higher / self / SuperAdmin denied', async () => {
    const users = patchOwnedUsersCollection(
      {
        slug: 'users',
        fields: [{ name: 'email', type: 'email' }],
        access: {},
      } as never,
      {
        usersSlug: 'users',
        loginFlags: { emailAndPassword: true },
      }
    )
    const del = users.access?.delete
    expect(del).toBeTypeOf('function')

    const editorCaller = {
      id: 'editor-1',
      type: 'human',
      isActive: true,
      provisioningStatus: 'none',
      authChannel: BA_ADMIN_SESSION_CHANNEL,
      roles: [
        {
          name: 'Editor',
          permissions: {
            collections: {
              users: { delete: true, read: true },
              projects: { read: true },
            },
          },
        },
      ],
    }

    const findByID = async ({ id }: { id: string }) => {
      if (id === 'lower') {
        return {
          id: 'lower',
          roles: [
            {
              name: 'Viewer',
              permissions: { collections: { projects: { read: true } } },
            },
          ],
        }
      }
      if (id === 'higher') {
        return {
          id: 'higher',
          roles: [
            {
              name: 'Senior',
              permissions: { collections: { secrets: { delete: true } } },
            },
          ],
        }
      }
      if (id === 'root-user') {
        return {
          id: 'root-user',
          roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin', permissions: {} }],
        }
      }
      if (id === 'editor-1') {
        return { id: 'editor-1', roles: editorCaller.roles }
      }
      return null
    }

    const reqBase = {
      user: editorCaller,
      payload: { findByID },
    }

    expect(await del!({ id: 'lower', req: reqBase } as never)).toBe(true)
    expect(await del!({ id: 'higher', req: reqBase } as never)).toBe(false)
    expect(await del!({ id: 'root-user', req: reqBase } as never)).toBe(false)
    expect(await del!({ id: 'editor-1', req: reqBase } as never)).toBe(false)
  })

  test('list read for non-SuperAdmin excludes roles above ceiling', async () => {
    const users = patchOwnedUsersCollection(
      {
        slug: 'users',
        fields: [{ name: 'email', type: 'email' }],
        access: {},
      } as never,
      {
        usersSlug: 'users',
        loginFlags: { emailAndPassword: true },
      }
    )
    const read = users.access?.read
    expect(read).toBeTypeOf('function')
    const result = await read!({
      id: undefined,
      req: {
        user: {
          id: 'admin-1',
          type: 'human',
          isActive: true,
          provisioningStatus: 'none',
          authChannel: BA_ADMIN_SESSION_CHANNEL,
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
        payload: {
          find: async ({ collection }: { collection: string }) => ({
            docs:
              collection === 'users'
                ? [{ id: 'multi-role-user' }]
                : [
                    {
                      id: 'root-role-id',
                      name: 'Super Admin',
                      pasSystemRole: 'super-admin',
                      permissions: {},
                    },
                    {
                      id: 'senior-role-id',
                      name: 'Senior',
                      permissions: { collections: { secrets: { delete: true } } },
                    },
                    {
                      id: 'editor-role-id',
                      name: 'Editor',
                      permissions: {
                        collections: { projects: { read: true }, users: { read: true } },
                      },
                    },
                  ],
          }),
        },
      },
    } as never)
    expect(result).toEqual({ id: { not_in: ['multi-role-user'] } })
  })

  test('list read paginates role catalogs beyond 500 records', async () => {
    const users = patchOwnedUsersCollection(
      { slug: 'users', fields: [{ name: 'email', type: 'email' }], access: {} } as never,
      {
        usersSlug: 'users',
        loginFlags: { emailAndPassword: true },
      }
    )
    const findCalls: number[] = []
    const caller = {
      id: 'editor-1',
      type: 'human',
      isActive: true,
      provisioningStatus: 'none',
      authChannel: BA_ADMIN_SESSION_CHANNEL,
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
    }
    const find = async ({ collection, page }: { collection: string; page?: number }) => {
      if (collection === 'users') return { docs: [{ id: 'multi-role-user' }], hasNextPage: false }
      findCalls.push(page ?? 1)
      if (page === 1) {
        return {
          docs: Array.from({ length: 500 }, (_, index) => ({
            id: `role-${index}`,
            name: 'Editor',
            permissions: { collections: { projects: { read: true }, users: { read: true } } },
          })),
          hasNextPage: true,
        }
      }
      return {
        docs: [
          {
            id: 'root-role-id',
            name: 'Super Admin',
            pasSystemRole: 'super-admin',
            permissions: {},
          },
          {
            id: 'senior-role-id',
            name: 'Senior',
            permissions: { collections: { secrets: { delete: true } } },
          },
        ],
        hasNextPage: false,
      }
    }

    const result = await users.access!.read!({
      id: undefined,
      req: {
        user: caller,
        payload: {
          find,
        },
      },
    } as never)

    expect(findCalls).toEqual([1, 2])
    expect(result).toEqual({
      id: { not_in: ['multi-role-user'] },
    })
  })

  test('list read fails closed when the role lookup fails', async () => {
    const users = patchOwnedUsersCollection(
      { slug: 'users', fields: [{ name: 'email', type: 'email' }], access: {} } as never,
      {
        usersSlug: 'users',
        loginFlags: { emailAndPassword: true },
      }
    )
    const caller = {
      id: 'editor-1',
      type: 'human',
      isActive: true,
      provisioningStatus: 'none',
      authChannel: BA_ADMIN_SESSION_CHANNEL,
      roles: [
        {
          name: 'Editor',
          permissions: { collections: { users: { read: true }, projects: { read: true } } },
        },
      ],
    }
    const find = async () => {
      throw new Error('role store unavailable')
    }

    const result = await users.access!.read!({
      id: undefined,
      req: { user: caller, payload: { find, logger: { error: () => undefined } } },
    } as never)

    expect(result).toBe(false)
  })

  test('list read fails closed when a later role page fails', async () => {
    const users = patchOwnedUsersCollection(
      { slug: 'users', fields: [{ name: 'email', type: 'email' }], access: {} } as never,
      {
        usersSlug: 'users',
        loginFlags: { emailAndPassword: true },
      }
    )
    const caller = {
      id: 'editor-1',
      type: 'human',
      isActive: true,
      provisioningStatus: 'none',
      authChannel: BA_ADMIN_SESSION_CHANNEL,
      roles: [
        {
          name: 'Editor',
          permissions: { collections: { users: { read: true }, projects: { read: true } } },
        },
      ],
    }
    const find = async ({ page }: { page?: number }) => {
      if (page === 2) throw new Error('second role page unavailable')
      return { docs: [], hasNextPage: true }
    }

    const result = await users.access!.read!({
      id: undefined,
      req: { user: caller, payload: { find, logger: { error: () => undefined } } },
    } as never)

    expect(result).toBe(false)
  })

  test('list read fails closed when the role catalog exceeds its page limit', async () => {
    const users = patchOwnedUsersCollection(
      { slug: 'users', fields: [{ name: 'email', type: 'email' }], access: {} } as never,
      {
        usersSlug: 'users',
        loginFlags: { emailAndPassword: true },
      }
    )
    let calls = 0
    const result = await users.access!.read!({
      id: undefined,
      req: {
        user: {
          id: 'editor-1',
          type: 'human',
          isActive: true,
          provisioningStatus: 'none',
          authChannel: BA_ADMIN_SESSION_CHANNEL,
          roles: [
            {
              name: 'Editor',
              permissions: {
                collections: { users: { read: true }, projects: { read: true } },
              },
            },
          ],
        },
        payload: {
          find: async () => {
            calls += 1
            return { docs: [], hasNextPage: true }
          },
          logger: { error: () => undefined },
        },
      },
    } as never)

    expect(result).toBe(false)
    expect(calls).toBe(20)
  })
  test('SuperAdmin list access does not require a role catalog lookup', async () => {
    const users = patchOwnedUsersCollection(
      { slug: 'users', fields: [{ name: 'email', type: 'email' }], access: {} } as never,
      {
        usersSlug: 'users',
        loginFlags: { emailAndPassword: true },
      }
    )
    const find = async () => {
      throw new Error('SuperAdmin must not need role lookup')
    }

    const result = await users.access!.read!({
      id: undefined,
      req: {
        user: {
          id: 'root-1',
          type: 'human',
          isActive: true,
          authChannel: BA_ADMIN_SESSION_CHANNEL,
          roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin', permissions: {} }],
        },
        payload: { find },
      },
    } as never)

    expect(result).toBe(true)
  })

  test('list read denies callers without users.read before role lookup', async () => {
    const users = patchOwnedUsersCollection(
      { slug: 'users', fields: [{ name: 'email', type: 'email' }], access: {} } as never,
      {
        usersSlug: 'users',
        loginFlags: { emailAndPassword: true },
      }
    )
    let queried = false

    const result = await users.access!.read!({
      id: undefined,
      req: {
        user: {
          id: 'viewer-1',
          type: 'human',
          isActive: true,
          authChannel: BA_ADMIN_SESSION_CHANNEL,
          roles: [{ name: 'Viewer', permissions: { collections: { projects: { read: true } } } }],
        },
        payload: {
          find: async () => {
            queried = true
            return { docs: [], hasNextPage: false }
          },
        },
      },
    } as never)

    expect(result).toBe(false)
    expect(queried).toBe(false)
  })

  test('unlock is denied', async () => {
    const users = patchOwnedUsersCollection(
      {
        slug: 'users',
        fields: [{ name: 'email', type: 'email' }],
        access: { unlock: () => true },
      } as never,
      {
        usersSlug: 'users',
        loginFlags: { emailAndPassword: true },
      }
    )
    expect(await users.access!.unlock!({} as never)).toBe(false)
  })
})
