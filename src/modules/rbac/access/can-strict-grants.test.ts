import { describe, expect, test } from 'bun:test'
import { effectivePermissions, pluginCollectionPermission, pluginGlobalPermission } from './can'

function userWithRolePermissions(permissions: unknown) {
  return {
    id: 'u1',
    isActive: true,
    provisioningStatus: 'none',
    roles: [{ id: 'r1', name: 'Editor', permissions }],
  } as never
}

describe('runtime grant evaluation accepts only boolean true', () => {
  test('truthy string collection grant is not authorization', () => {
    const user = userWithRolePermissions({ collections: { users: { update: 'yes' } } })
    expect(pluginCollectionPermission(user, 'users', 'update')).toBe(false)
  })

  test('truthy string global grant is not authorization', () => {
    const user = userWithRolePermissions({ globals: { site: { update: 'yes' } } })
    expect(pluginGlobalPermission(user, 'site', 'update')).toBe(false)
  })

  test('effective permissions drop malformed persisted values', () => {
    const user = userWithRolePermissions({
      collections: { users: { read: true, update: 'yes' } },
    })
    const perms = effectivePermissions(user)
    expect(perms?.collections?.users?.read).toBe(true)
    expect(perms?.collections?.users?.update).toBeUndefined()
  })

  test('boolean true is still authorization', () => {
    const user = userWithRolePermissions({ collections: { users: { update: true } } })
    expect(pluginCollectionPermission(user, 'users', 'update')).toBe(true)
  })
})

describe('Payload-generated principal shapes', () => {
  test('nullable fields and numeric ids evaluate like their absent equivalents', () => {
    const generated = {
      id: 7,
      isActive: true,
      provisioningStatus: null,
      roles: [{ id: 3, name: null, permissions: { collections: { posts: { read: true } } } }, 4],
    }
    expect(pluginCollectionPermission(generated, 'posts', 'read')).toBe(true)
    expect(pluginCollectionPermission({ ...generated, roles: null }, 'posts', 'read')).toBe(false)
    expect(pluginCollectionPermission({ ...generated, isActive: null }, 'posts', 'read')).toBe(true)
    const empty = effectivePermissions({ id: 1, roles: [{ id: 2, permissions: null }] })
    expect(empty?.collections ?? {}).toEqual({})
  })
})
