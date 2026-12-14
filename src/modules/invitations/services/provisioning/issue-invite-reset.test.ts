import { describe, expect, test } from 'bun:test'
import { issueInviteReset } from './issue-invite-reset'

describe('issueInviteReset role assignment input', () => {
  test('rejects the obsolete roleId alias at runtime', async () => {
    await expect(
      issueInviteReset(
        {} as never,
        {} as never,
        {
          email: 'person@example.test',
          roleId: 'legacy-role',
          actor: { type: 'system', reason: 'test' },
          reason: 'create',
        } as never
      )
    ).rejects.toThrow('roleId is unsupported; use roleIds')
  })
})
