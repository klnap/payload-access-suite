import { describe, expect, test } from 'bun:test'
import { forwardAuthRequest } from './auth-request-forward'

describe('forwardAuthRequest', () => {
  test('forwards POST with serialized body without reading the original stream', async () => {
    const consumed = new Request(
      'http://localhost/api/access-suite/auth/email-and-password/login-otp/verify',
      {
        method: 'POST',
        body: '{"code":"123456"}',
      }
    )
    await consumed.text()

    let seenBody: string | undefined
    const handler = () => async (req: Request) => {
      seenBody = await req.text()
      return new Response('ok')
    }

    const res = await forwardAuthRequest(
      handler,
      consumed,
      '/two-factor/verify-otp',
      '{"code":"123456"}'
    )
    expect(res.status).toBe(200)
    expect(seenBody).toBe('{"code":"123456"}')
  })
})
