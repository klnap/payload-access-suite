import { describe, expect, test } from 'bun:test'
import type { HostRuntimeDeps } from '../../plugin/runtime/types'
import { createDefaultSendReset } from './compose-auth-options'

function makeHost(resetPasswordTokenExpiresIn?: number) {
  const sent: Array<{ to: string; resetUrl: string; expiresAt: Date }> = []
  const host = {
    baseURL: 'https://app.example.test/',
    adminRoute: '/admin/',
    betterAuthOptions: {
      emailAndPassword:
        resetPasswordTokenExpiresIn === undefined ? {} : { resetPasswordTokenExpiresIn },
    },
    sendResetEmail: async (message: (typeof sent)[number]) => {
      sent.push(message)
    },
  } as Pick<HostRuntimeDeps, 'baseURL' | 'adminRoute' | 'betterAuthOptions' | 'sendResetEmail'>
  return { host, sent }
}

describe('createDefaultSendReset', () => {
  test('matches the configured token lifetime and preserves the token fragment', async () => {
    const { host, sent } = makeHost(900)
    const sendReset = createDefaultSendReset(host)
    const startedAt = Date.now()

    await sendReset({
      user: { email: 'User@Example.Test' },
      token: 'synthetic token',
      url: 'https://app.example.test/reset',
    } as never)

    const completedAt = Date.now()
    expect(sent).toHaveLength(1)
    expect(sent[0]?.to).toBe('user@example.test')
    expect(sent[0]?.resetUrl).toBe(
      'https://app.example.test/admin/reset-password?token=synthetic+token'
    )
    expect(sent[0]?.expiresAt.getTime()).toBeGreaterThanOrEqual(startedAt + 900_000)
    expect(sent[0]?.expiresAt.getTime()).toBeLessThanOrEqual(completedAt + 900_000)
  })

  test('uses Better Auth default lifetime when the host leaves it unset', async () => {
    const { host, sent } = makeHost()
    const sendReset = createDefaultSendReset(host)
    const startedAt = Date.now()

    await sendReset({
      user: { email: 'user@example.test' },
      token: 'synthetic',
      url: 'https://app.example.test/reset',
    } as never)

    const completedAt = Date.now()
    expect(sent[0]?.expiresAt.getTime()).toBeGreaterThanOrEqual(startedAt + 3_600_000)
    expect(sent[0]?.expiresAt.getTime()).toBeLessThanOrEqual(completedAt + 3_600_000)
  })
})
