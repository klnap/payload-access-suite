import { describe, expect, test } from 'bun:test'
import { canManageTargetCredentials } from './can-read-target-user'

const editor = {
  id: 'ed',
  isActive: true,
  roles: [{ id: 'r1', name: 'Editor', permissions: { collections: { posts: { read: true } } } }],
} as never
const usersAdmin = {
  id: 'ua',
  isActive: true,
  roles: [
    {
      id: 'r2',
      name: 'UserAdmin',
      permissions: { collections: { users: { update: true, read: true } } },
    },
  ],
} as never
const root = {
  id: 'super-admin',
  isActive: true,
  roles: [{ id: 'rr', name: 'Super Admin', pasSystemRole: 'super-admin' }],
} as never
const roleless = { id: 'nr', isActive: true, roles: [] } as never
const sameRoleEditor = {
  id: 'se',
  isActive: true,
  roles: [{ id: 'r3', name: 'Reader', permissions: { collections: { users: { read: true } } } }],
} as never

describe('canManageTargetCredentials', () => {
  test('a non-SuperAdmin admin cannot reset a roleless account', () => {
    expect(canManageTargetCredentials(usersAdmin, roleless)).toBe(false)
  })

  test('root may reset a roleless account', () => {
    expect(canManageTargetCredentials(root, roleless)).toBe(true)
  })

  test('a non-SuperAdmin admin may reset a target within its ceiling', () => {
    expect(canManageTargetCredentials(usersAdmin, sameRoleEditor)).toBe(true)
  })

  test('a non-SuperAdmin admin cannot reset a target above its ceiling', () => {
    const higher = {
      id: 'hi',
      isActive: true,
      roles: [
        {
          id: 'r9',
          name: 'Higher',
          permissions: {
            collections: { users: { update: true, read: true }, secrets: { read: true } },
          },
        },
      ],
    } as never
    expect(canManageTargetCredentials(editor, higher)).toBe(false)
  })
})
