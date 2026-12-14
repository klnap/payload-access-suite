import { describe, expect, mock, test } from 'bun:test'
import type { Payload } from 'payload'
import { jsonRequestBody } from '../../../tests/helpers/json-request-body'
import { registerTestAccessSuite } from '../../../tests/helpers/register-test-access-suite'
import { createPasswordEndpoints } from '../../modules/auth/methods/email-and-password/endpoints/passwords'
import { createRequestPasswordEmail } from '../../modules/auth/methods/email-and-password/services/request-password-email'
import { API_PATH } from '../../shared/paths/api-paths'

function passwordEmailHandler(sourceAddress?: (request: Request) => string | undefined) {
  const handler = createPasswordEndpoints({
    usersSlug: 'users',
    sourceAddress,
  }).find((e) => e.path === API_PATH.users.requestPasswordEmail && e.method === 'post')?.handler
  if (!handler) throw new Error('missing request-password-email handler')
  return async (headers: Headers) => {
    const requestPasswordEmail = mock(async () => ({ ok: true as const }))
    const res = await handler!({
      ...jsonRequestBody({ email: 'victim@example.test' }, headers),
      payload: registerTestAccessSuite(
        {},
        { passwords: { requestEmail: requestPasswordEmail } }
      ) as unknown as Payload,
    } as never)
    expect(res.status).toBe(200)
    return requestPasswordEmail.mock.calls[0]?.[0] as { sourceAddress?: string } | undefined
  }
}

describe('host sourceAddress resolver', () => {
  test('host value is used', async () => {
    const resolver = mock((request: Request) => request.headers.get('x-edge-ip') ?? undefined)
    const send = passwordEmailHandler(resolver)
    const args = await send(
      new Headers({ 'x-edge-ip': '198.51.100.9', 'x-forwarded-for': '1.2.3.4' })
    )
    expect(args?.sourceAddress).toBe('198.51.100.9')
    expect(resolver).toHaveBeenCalledTimes(1)
  })

  test('host returning undefined sends no source, so the per-source limit is skipped', async () => {
    const send = passwordEmailHandler(() => undefined)
    const args = await send(new Headers({ 'x-forwarded-for': '198.51.100.9' }))
    expect(args?.sourceAddress).toBeUndefined()

    const consumeRateLimit = mock(async () => ({ allowed: false }))
    const getPayload = mock(async () => {
      throw new Error('account lookup reached while rate limited')
    })
    const request = createRequestPasswordEmail(
      { authMethods: {}, consumeRateLimit, getPayload } as never,
      {} as never,
      { $context: Promise.resolve({ internalAdapter: { findAccounts: async () => [] } }) } as never,
      {
        sendPasswordReset: mock(async () => ({ ok: true as const })),
        sendSetPassword: mock(async () => ({ ok: true as const })),
      } as never
    )
    await request({ email: 'victim@example.test', sourceAddress: args?.sourceAddress })
    expect(consumeRateLimit).toHaveBeenCalledTimes(1)
    expect(consumeRateLimit.mock.calls[0]?.[0]).toMatchObject({
      key: 'pwd-email:victim@example.test',
    })
  })

  test('without a host resolver, no source is sent even when the platform sets x-forwarded-for', async () => {
    const send = passwordEmailHandler()
    const args = await send(new Headers({ 'x-forwarded-for': '203.0.113.1, 192.0.2.44' }))
    expect(args?.sourceAddress).toBeUndefined()
  })
})
