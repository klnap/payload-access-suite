import { describe, expect, test } from 'bun:test'
import { createCreateSharedUser } from './create-shared-user'

describe('createSharedUser role assignment input', () => {
  test('rejects the obsolete roleId alias at runtime', async () => {
    const create = createCreateSharedUser({} as never, {} as never, {
      issueInviteReset: async () => {
        throw new Error('unexpected invitation path')
      },
      abandonInviteProvisioningUser: async () => {},
    })

    await expect(
      create({
        email: 'person@example.test',
        firstName: 'Person',
        lastName: 'Tester',
        roleId: 'legacy-role',
      } as never)
    ).rejects.toThrow('roleId is unsupported; use roleIds')
  })

  test('rejects direct-provisioning identity fields on the invitation path', async () => {
    const create = createCreateSharedUser({} as never, {} as never, {
      issueInviteReset: async () => {
        throw new Error('unexpected invitation path')
      },
      abandonInviteProvisioningUser: async () => {},
    })

    await expect(
      create({
        email: 'person@example.test',
        firstName: 'Person',
        lastName: 'Tester',
        roleIds: ['role'],
        idempotencyKey: 'key',
      })
    ).rejects.toThrow('id and idempotencyKey require skipInvite: true')
  })
})
