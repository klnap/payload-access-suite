import { describe, expect, mock, test } from 'bun:test'
import { createRequestPasswordEmail } from '../../src/modules/auth/methods/email-and-password/services/request-password-email'

function makeHost(allowed: boolean) {
  const consumeRateLimit = mock(async () => ({ allowed }))
  const host = {
    authMethods: {},
    consumeRateLimit,
    // Any account lookup would call getPayload; a denied request must never reach it.
    getPayload: mock(async () => {
      throw new Error('account lookup reached while rate limited')
    }),
  }
  return { host, consumeRateLimit }
}

function makeDeps() {
  return {
    sendPasswordReset: mock(async () => ({ ok: true as const })),
    sendSetPassword: mock(async () => ({ ok: true as const })),
  }
}

describe('password reset request is throttled per address', () => {
  test('over the limit: uniform ok response, no lookup, no mail', async () => {
    const { host, consumeRateLimit } = makeHost(false)
    const deps = makeDeps()
    const request = createRequestPasswordEmail(
      host as never,
      {} as never,
      { $context: Promise.resolve({ internalAdapter: { findAccounts: async () => [] } }) } as never,
      deps as never
    )

    const result = await request({ email: 'Victim@Example.test ' })

    expect(result).toEqual({ ok: true })
    expect(consumeRateLimit).toHaveBeenCalledTimes(1)
    expect(consumeRateLimit.mock.calls[0]?.[0]).toMatchObject({
      key: 'pwd-email:victim@example.test',
      limit: 5,
    })
    expect(deps.sendPasswordReset).not.toHaveBeenCalled()
    expect(deps.sendSetPassword).not.toHaveBeenCalled()
    expect(host.getPayload).not.toHaveBeenCalled()
  })
})

describe('password reset request is throttled per source', () => {
  test('source over the limit: uniform ok, no address bucket consumed, no lookup', async () => {
    const consumeRateLimit = mock(async ({ key }: { key: string }) => ({
      allowed: !key.startsWith('pwd-src:'),
    }))
    const getPayload = mock(async () => {
      throw new Error('account lookup reached while rate limited')
    })
    const deps = makeDeps()
    const request = createRequestPasswordEmail(
      { authMethods: {}, consumeRateLimit, getPayload } as never,
      {} as never,
      { $context: Promise.resolve({ internalAdapter: { findAccounts: async () => [] } }) } as never,
      deps as never
    )

    const result = await request({ email: 'victim@example.test', sourceAddress: '203.0.113.7' })

    expect(result).toEqual({ ok: true })
    expect(consumeRateLimit).toHaveBeenCalledTimes(1)
    expect(consumeRateLimit.mock.calls[0]?.[0]).toMatchObject({
      key: 'pwd-src:203.0.113.7',
      limit: 20,
    })
    expect(getPayload).not.toHaveBeenCalled()
    expect(deps.sendPasswordReset).not.toHaveBeenCalled()
  })
})
