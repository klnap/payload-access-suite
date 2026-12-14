import { describe, expect, test } from 'bun:test'
import { hasSuperAdmin } from './has-super-admin'

describe('hasSuperAdmin', () => {
  test('returns false when schema tables are missing', async () => {
    const payload = {
      find: async () => {
        throw Object.assign(new Error('Failed query'), {
          cause: { code: '42P01', message: 'relation "roles" does not exist' },
        })
      },
    } as never

    await expect(hasSuperAdmin(payload, 'users')).resolves.toBe(false)
  })

  // Minimal store: returns the role and user documents requested by the state inspection.
  function storePayload(users: Array<Record<string, unknown>>) {
    return {
      find: async ({ collection }: { collection: string }) =>
        collection === 'roles'
          ? {
              docs: [{ id: 'super-admin-role', name: 'Super Admin', pasSystemRole: 'super-admin' }],
            }
          : {
              docs: users.filter(
                (user) => user.isActive === true && user.provisioningStatus === 'none'
              ),
            },
    } as never
  }

  test('a sole deactivated SuperAdmin holder is an invalid initialized state', async () => {
    const payload = storePayload([{ id: 'u1', isActive: false, provisioningStatus: 'none' }])
    await expect(hasSuperAdmin(payload, 'users')).resolves.toBe(false)
  })

  test('an active SuperAdmin holder counts', async () => {
    const payload = storePayload([{ id: 'u1', isActive: true, provisioningStatus: 'none' }])
    await expect(hasSuperAdmin(payload, 'users')).resolves.toBe(true)
  })

  test('multiple holders count when one is active', async () => {
    const payload = storePayload([
      { id: 'u1', isActive: false, provisioningStatus: 'none' },
      { id: 'u2', isActive: true, provisioningStatus: 'none' },
    ])
    await expect(hasSuperAdmin(payload, 'users')).resolves.toBe(true)
  })
})
