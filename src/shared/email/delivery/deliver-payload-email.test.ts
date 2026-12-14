import { describe, expect, mock, test } from 'bun:test'
import type { Payload } from 'payload'
import { deliverPayloadEmail } from './deliver-payload-email'

const message = { to: 'user@example.test', subject: 'Test', html: '<p>synthetic-content</p>' }

describe('native Payload email delivery', () => {
  test('does not call the native console fallback', async () => {
    const sendEmail = mock(async () => {})
    const payload = { config: {}, email: { name: 'console' }, sendEmail } as unknown as Payload
    await expect(deliverPayloadEmail(payload, message)).rejects.toThrow('email unavailable')
    expect(sendEmail).not.toHaveBeenCalled()
  })

  test('accepts void and provider results, including configured adapters named console', async () => {
    for (const result of [undefined, { accepted: ['user@example.test'] }]) {
      const sendEmail = mock(async () => result)
      const payload = {
        config: { email: () => ({}) },
        email: { name: 'console' },
        sendEmail,
      } as unknown as Payload
      await expect(deliverPayloadEmail(payload, message)).resolves.toBeUndefined()
      expect(sendEmail).toHaveBeenCalledWith(message)
    }
  })

  test('sanitizes and rejects provider failures in every environment', async () => {
    const original = process.env.NODE_ENV
    try {
      for (const env of ['development', 'test', 'production']) {
        process.env.NODE_ENV = env
        const warn = mock(() => {})
        const payload = {
          config: { email: () => ({}) },
          logger: { warn },
          sendEmail: async () => {
            throw new Error('sensitive provider message')
          },
        } as unknown as Payload
        await expect(deliverPayloadEmail(payload, message)).rejects.toThrow(
          'payload-access-suite: email delivery failed. Check the Payload email adapter and transport.'
        )
        expect(JSON.stringify(warn.mock.calls)).not.toContain('sensitive provider message')
        expect(JSON.stringify(warn.mock.calls)).not.toContain('synthetic-content')
      }
    } finally {
      if (original === undefined) delete process.env.NODE_ENV
      else process.env.NODE_ENV = original
    }
  })
})
