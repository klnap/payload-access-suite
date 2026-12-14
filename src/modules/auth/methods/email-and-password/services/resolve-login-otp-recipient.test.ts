import { describe, expect, test } from 'bun:test'
import type { Payload } from 'payload'
import { resolveLoginOtpRecipient } from './resolve-login-otp-recipient'

function getPayload(email: string | undefined): () => Promise<Payload> {
  return async () =>
    ({
      config: { admin: { user: 'users' } },
      find: async () => ({ docs: email ? [{ email }] : [] }),
    }) as unknown as Payload
}

describe('resolveLoginOtpRecipient', () => {
  test('prefers auth email when present', async () => {
    const payload = getPayload('fallback@example.com')
    await expect(resolveLoginOtpRecipient(payload, 'u1', '  Sign-In@Example.com ')).resolves.toBe(
      'sign-in@example.com'
    )
  })

  test('loads email from Payload users when auth email missing', async () => {
    const payload = getPayload('from-payload@example.com')
    await expect(resolveLoginOtpRecipient(payload, 'u1', null)).resolves.toBe(
      'from-payload@example.com'
    )
  })

  test('returns null when no email anywhere', async () => {
    const payload = getPayload(undefined)
    await expect(resolveLoginOtpRecipient(payload, 'u1', '')).resolves.toBeNull()
  })
})
