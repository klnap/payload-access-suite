import { afterEach, describe, expect, mock, test } from 'bun:test'
import type { Payload } from 'payload'
import { lastForwardedHop } from '../../src/shared/http/last-forwarded-hop'
import { API_PATH } from '../../src/shared/paths/api-paths'
import { jsonRequestBody } from '../helpers/json-request-body'
import { registerTestAccessSuite } from '../helpers/register-test-access-suite'

const { createPasswordEndpoints } = await import(
  '../../src/modules/auth/methods/email-and-password/endpoints/passwords'
)

const originalEnv = process.env.TRUST_PROXY_HEADERS
afterEach(() => {
  if (originalEnv === undefined) delete process.env.TRUST_PROXY_HEADERS
  else process.env.TRUST_PROXY_HEADERS = originalEnv
})

const forged = (ip: string) =>
  new Headers({
    'cf-connecting-ip': ip,
    'x-forwarded-for': `${ip}, 10.0.0.1`,
    'x-real-ip': ip,
  })

describe('client IP is taken only from a host-trusted source (M3)', () => {
  test('without a host resolver, forged proxy headers are ignored, even when an env var asks to trust them', async () => {
    for (const value of [undefined, '1']) {
      if (value === undefined) delete process.env.TRUST_PROXY_HEADERS
      else process.env.TRUST_PROXY_HEADERS = value
      expect(await forwardedIp(forged('198.51.100.9'))).toBeUndefined()
    }
  })

  test('rotating forged headers cannot mint distinct buckets without a host resolver', async () => {
    const seen = new Set(
      await Promise.all(Array.from({ length: 20 }, (_, i) => forwardedIp(forged(`203.0.113.${i}`))))
    )
    expect([...seen]).toEqual([undefined])
  })

  test('a host resolver returning undefined reaches the service as no source', async () => {
    expect(await forwardedIp(forged('198.51.100.9'), () => undefined)).toBeUndefined()
  })
})

describe('lastForwardedHop', () => {
  test('returns the last entry and ignores a spoofed earlier entry', () => {
    expect(lastForwardedHop(new Headers({ 'x-forwarded-for': '192.0.2.44' }))).toBe('192.0.2.44')
    expect(lastForwardedHop(new Headers({ 'x-forwarded-for': '203.0.113.1, 192.0.2.44' }))).toBe(
      '192.0.2.44'
    )
    expect(lastForwardedHop({ 'x-forwarded-for': '203.0.113.2, 192.0.2.44' })).toBe('192.0.2.44')
  })

  test('returns undefined for empty input', () => {
    expect(lastForwardedHop(new Headers())).toBeUndefined()
    expect(lastForwardedHop({})).toBeUndefined()
    expect(lastForwardedHop(new Headers({ 'x-forwarded-for': '192.0.2.44,  ' }))).toBeUndefined()
  })
})

async function forwardedIp(
  headers: Headers,
  sourceAddress?: (request: Request) => string | undefined
): Promise<string | undefined> {
  const handler = createPasswordEndpoints({ usersSlug: 'users', sourceAddress }).find(
    (e) => e.path === API_PATH.users.requestPasswordEmail && e.method === 'post'
  )?.handler
  if (!handler) throw new Error('missing request-password-email handler')
  const requestPasswordEmail = mock(async () => ({ ok: true as const }))
  const res = await handler({
    ...jsonRequestBody({ email: 'victim@example.test' }, headers),
    payload: registerTestAccessSuite(
      {},
      { passwords: { requestEmail: requestPasswordEmail } }
    ) as unknown as Payload,
  } as never)
  if (res.status !== 200) throw new Error(`unexpected status ${res.status}`)
  return (requestPasswordEmail.mock.calls[0]?.[0] as { sourceAddress?: string } | undefined)
    ?.sourceAddress
}
