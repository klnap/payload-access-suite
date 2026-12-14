import { describe, expect, mock, test } from 'bun:test'
import type { Config, Payload } from 'payload'
import { registerTestAccessSuite } from '../../../tests/helpers/register-test-access-suite'
import { createBetterAuthEndpoints } from '../../better-auth/payload-endpoint'
import { createPasswordEndpoints } from '../../modules/auth/methods/email-and-password/endpoints/passwords'
import { setRegisteredHost } from '../../payload/context/host-registry'
import { API_PATH } from '../../shared/paths/api-paths'
import { accessSuite } from '../runtime/create-runtime'

describe('Better Auth Payload endpoints', () => {
  test('forwards GET and POST requests through the standard Payload endpoint contract', async () => {
    const forwarded: Request[] = []
    const endpoints = createBetterAuthEndpoints(async (_payload, request) => {
      forwarded.push(request)
      return new Response('ok', {
        headers: { 'set-cookie': 'access-session=token; HttpOnly; Secure; SameSite=Lax' },
      })
    })

    expect(endpoints.map(({ path, method }) => [path, method])).toEqual([
      ['/access-suite/auth/:path*', 'get'],
      ['/access-suite/auth/:path*', 'post'],
    ])

    for (const method of ['GET', 'POST'] as const) {
      const request = new Request('https://example.test/api/access-suite/auth/get-session', {
        method,
        ...(method === 'POST' ? { body: '{}' } : {}),
      })
      const endpoint = endpoints.find((candidate) => candidate.method === method.toLowerCase())
      if (!endpoint) throw new Error(`missing ${method} auth endpoint`)
      const response = await endpoint.handler(request as never)

      if (method === 'GET') {
        expect(forwarded.at(-1)).toBe(request)
      } else {
        expect(await forwarded.at(-1)!.text()).toBe('{}')
      }
      expect(response.headers.get('set-cookie')).toContain('access-session=token')
      expect(await response.text()).toBe('ok')
    }
  })

  test('rejects oversized auth bodies before forwarding them to Better Auth', async () => {
    let forwarded = false
    const endpoints = createBetterAuthEndpoints(async () => {
      forwarded = true
      return new Response('ok')
    })
    const handler = endpoints.find(({ method }) => method === 'post')!.handler
    const request = new Request('https://example.test/api/access-suite/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ padding: 'x'.repeat(64 * 1024) }),
    })

    const response = await handler(request as never)

    expect(response.status).toBe(413)
    expect(forwarded).toBe(false)
  })

  test('forwards bounded auth request bodies unchanged', async () => {
    const endpoints = createBetterAuthEndpoints(async (_payload, request) => {
      expect(await request.json()).toEqual({ email: 'user@example.test' })
      return new Response('ok')
    })
    const handler = endpoints.find(({ method }) => method === 'post')!.handler
    const request = new Request('https://example.test/api/access-suite/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'user@example.test' }),
    })

    const response = await handler(request as never)

    expect(response.status).toBe(200)
  })
})

function findHandler(path: string, method: string) {
  const config = accessSuite({ secret: 's'.repeat(32) })({} as Config)
  if (config instanceof Promise) throw new Error('expected sync plugin')
  const endpoints = config.endpoints ?? []
  const ep = endpoints.find((e) => e.path === path && e.method === method)
  if (!ep?.handler) throw new Error(`missing ${method} ${path}`)
  return ep.handler
}

const adminUser = {
  id: 'admin-1',
  type: 'human',
  authChannel: 'ba-admin-session',
  roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }],
}

function jsonRequestBody(body: unknown, headers?: HeadersInit) {
  const request = new Request('https://example.test', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...Object.fromEntries(new Headers(headers)) },
    body: JSON.stringify(body),
  })
  return { body: request.body, headers: request.headers }
}

describe('rbac HTTP handlers (contract smoke)', () => {
  test('POST /rbac/invite rejects the obsolete roleId alias, including alongside roleIds', async () => {
    const handler = findHandler(API_PATH.invitations.invite, 'post')
    for (const body of [
      { email: 'user@example.com', firstName: 'User', lastName: 'Tester', roleId: 'role-1' },
      {
        email: 'user@example.com',
        firstName: 'User',
        lastName: 'Tester',
        roleId: 'role-1',
        roleIds: ['role-2'],
      },
    ]) {
      const response = await handler({
        ...jsonRequestBody(body),
        user: adminUser,
        payload: {},
      } as never)
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: 'roleId is unsupported; use roleIds' })
    }
  })

  test('POST /rbac/auth/request-password-email returns identical 200 bodies', async () => {
    const requestPasswordEmail = mock(async () => ({ ok: true as const }))
    const payload = registerTestAccessSuite(
      {},
      { passwords: { requestEmail: requestPasswordEmail } }
    ) as Payload

    const handler = findHandler(API_PATH.users.requestPasswordEmail, 'post')
    const resKnown = await handler({
      ...jsonRequestBody({ email: 'known@example.com' }),
      payload,
    } as never)
    const resUnknown = await handler({
      ...jsonRequestBody({ email: 'unknown@example.com' }),
      payload,
    } as never)

    expect(resKnown.status).toBe(200)
    expect(resUnknown.status).toBe(200)
    const knownBody = await resKnown.json()
    const unknownBody = await resUnknown.json()
    expect(knownBody).toEqual(unknownBody)
    expect(knownBody).toEqual({ ok: true })
  })

  test('password recovery hides internal failures and keeps a server diagnostic', async () => {
    const logger = { error: mock(() => undefined) }
    const payload = registerTestAccessSuite(
      { logger },
      {
        passwords: {
          requestEmail: mock(async () => {
            throw new Error('database connection string')
          }),
        },
      }
    ) as unknown as Payload
    const handler = findHandler(API_PATH.users.requestPasswordEmail, 'post')
    const response = await handler({
      ...jsonRequestBody({ email: 'user@example.test' }),
      payload,
    } as never)

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({
      error: 'Unable to complete your request. Try again.',
    })
    expect(logger.error).toHaveBeenCalledTimes(1)
  })

  test('POST /rbac/invite returns stable conflict code from pre-check', async () => {
    const findCalls: string[] = []
    const payload = registerTestAccessSuite(
      {
        find: mock(async (args: { collection: string }) => {
          findCalls.push(args.collection)
          if (args.collection === 'invitations') {
            return { docs: [{ id: 'inv-live' }] }
          }
          return { docs: [] }
        }),
      },
      {
        users: { create: mock(async () => ({ invitationId: 'x' })) },
      }
    ) as unknown as Payload

    const handler = findHandler(API_PATH.invitations.invite, 'post')
    const res = await handler({
      user: adminUser,
      ...jsonRequestBody({
        email: 'user@example.com',
        firstName: 'User',
        lastName: 'Tester',
        roleIds: ['role-1'],
      }),
      payload,
    } as never)

    expect(res.status).toBe(409)
    const body = (await res.json()) as { code?: string }
    expect(body.code).toBe('live_invitation_exists')
    expect(findCalls[0]).toBe('invitations')
  })

  test('admin password email attributes the authenticated administrator', async () => {
    const reset = mock(async () => ({ ok: true as const }))
    const payload = {
      db: {},
      config: { admin: { user: 'users' }, collections: [{ slug: 'users' }] },
      collections: { users: { customIDType: 'text' } },
      findByID: async () => ({ id: 'target-user', roles: [] }),
    } as unknown as Payload
    setRegisteredHost(payload, {
      nativePasswordEmail: { reset },
      withAdvisoryLocks: async (_locks: unknown, run: () => Promise<unknown>) => run(),
    } as never)
    const handler = findHandler(API_PATH.users.sendPasswordReset, 'post')
    const result = await handler({
      user: adminUser,
      payload,
      ...jsonRequestBody({ userId: 'target-user', actor: { type: 'human', userId: 'other' } }),
    } as never)
    expect(result.status).toBe(200)
    expect(reset).toHaveBeenCalledWith(
      { userId: 'target-user' },
      { actor: { type: 'human', userId: adminUser.id }, channel: 'admin' }
    )
  })

  test('POST /rbac/invitations/revoke ignores untrusted attribution and requires authentication', async () => {
    const revokeInvitation = mock(async () => ({ ok: true }))
    const handler = findHandler(API_PATH.invitations.revoke, 'post')
    const res = await handler({
      ...jsonRequestBody({ invitationId: 'inv-1', actor: { type: 'system' } }),
      payload: registerTestAccessSuite({}, { invitations: { revoke: revokeInvitation } }),
    } as never)
    expect(res.status).toBe(401)
    expect(revokeInvitation).not.toHaveBeenCalled()
  })

  test('POST /rbac/invitations/resend sends by email, never returns the token', async () => {
    const issueInviteReset = mock(async () => ({
      invitationId: 'inv-2',
      expiresAt: '2099-01-01T00:00:00.000Z',
      inviteUrl: 'http://test/invite?token=secret',
      emailSent: true,
    }))
    const payload = registerTestAccessSuite(
      {
        findByID: mock(async () => ({
          userId: 'u1',
          email: 'a@b.c',
          status: 'expired',
          authorizedRoleIds: ['role-1'],
        })),
        find: mock(async () => ({
          docs: [{ id: 'role-1', name: 'Writer', permissions: {} }],
        })),
      },
      { invitations: { issue: issueInviteReset } }
    ) as unknown as Payload

    const handler = findHandler(API_PATH.invitations.resend, 'post')
    const res = await handler({
      user: adminUser,
      ...jsonRequestBody({ invitationId: 'inv-2', sendEmail: true }),
      payload,
    } as never)

    expect(res.status).toBe(200)
    expect(issueInviteReset).toHaveBeenCalled()
    const body = (await res.json()) as Record<string, unknown>
    expect(body.invitationId).toBe('inv-2')
    expect(body.emailSent).toBe(true)
    expect('inviteUrl' in body).toBe(false)
  })

  test('POST /rbac/invitations/resend works for a pending invitation (the missed-invite case)', async () => {
    const issueInviteReset = mock(async () => ({
      invitationId: 'inv-p',
      expiresAt: '2099-01-01T00:00:00.000Z',
      inviteUrl: 'http://test/invite?token=secret',
      emailSent: true,
    }))
    const payload = registerTestAccessSuite(
      {
        findByID: mock(async () => ({
          userId: 'u2',
          email: 'p@b.c',
          status: 'pending',
          authorizedRoleIds: ['role-1'],
        })),
        find: mock(async () => ({ docs: [{ id: 'role-1', name: 'Writer', permissions: {} }] })),
      },
      { invitations: { issue: issueInviteReset } }
    ) as unknown as Payload

    const handler = findHandler(API_PATH.invitations.resend, 'post')
    const res = await handler({
      user: adminUser,
      ...jsonRequestBody({ invitationId: 'inv-p', sendEmail: true }),
      payload,
    } as never)

    expect(res.status).toBe(200)
    expect(issueInviteReset).toHaveBeenCalled()
    expect('inviteUrl' in ((await res.json()) as object)).toBe(false)
  })

  test('POST /rbac/invitations/resend reports a failed email and returns no link', async () => {
    const issueInviteReset = mock(async () => ({
      invitationId: 'inv-f',
      expiresAt: '2099-01-01T00:00:00.000Z',
      inviteUrl: 'http://test/invite?token=secret',
      emailSent: false,
    }))
    const payload = registerTestAccessSuite(
      {
        findByID: mock(async () => ({
          userId: 'u3',
          email: 'f@b.c',
          status: 'pending',
          authorizedRoleIds: ['role-1'],
        })),
        find: mock(async () => ({ docs: [{ id: 'role-1', name: 'Writer', permissions: {} }] })),
      },
      { invitations: { issue: issueInviteReset } }
    ) as unknown as Payload

    const handler = findHandler(API_PATH.invitations.resend, 'post')
    const res = await handler({
      user: adminUser,
      ...jsonRequestBody({ invitationId: 'inv-f', sendEmail: true }),
      payload,
    } as never)

    expect(res.status).toBe(502)
    const text = await res.text()
    expect(text).not.toContain('secret')
    expect(text).not.toContain('token')
  })

  test('POST /rbac/invite denies admin without invitations.create', async () => {
    const writer = {
      id: 'writer-1',
      type: 'human',
      authChannel: 'ba-admin-session',
      roles: [
        {
          name: 'Writer',
          permissions: {
            collections: {
              pages: { create: true, read: true, update: true },
            },
          },
        },
      ],
    }
    const createSharedUser = mock(async () => ({ invitationId: 'x' }))
    const handler = findHandler(API_PATH.invitations.invite, 'post')
    const res = await handler({
      user: writer,
      ...jsonRequestBody({
        email: 'pwn@example.com',
        firstName: 'Pwn',
        lastName: 'Tester',
        roleIds: ['role-1'],
      }),
      payload: registerTestAccessSuite({}, { users: { create: createSharedUser } }) as never,
    } as never)
    expect(res.status).toBe(403)
    expect(createSharedUser).not.toHaveBeenCalled()
  })

  test('POST /rbac/invitations/resend refuses sendEmail false without invitations.create', async () => {
    const updater = {
      id: 'updater-1',
      type: 'human',
      authChannel: 'ba-admin-session',
      roles: [
        {
          name: 'Updater',
          permissions: {
            collections: {
              invitations: { read: true, update: true },
            },
          },
        },
      ],
    }
    const issueInviteReset = mock(async () => ({
      invitationId: 'inv-3',
      expiresAt: '2099-01-01T00:00:00.000Z',
      inviteUrl: 'http://test/invite?token=secret',
    }))
    const handler = findHandler(API_PATH.invitations.resend, 'post')
    const res = await handler({
      user: updater,
      ...jsonRequestBody({ invitationId: 'inv-3', sendEmail: false }),
      payload: registerTestAccessSuite({}, { invitations: { issue: issueInviteReset } }) as never,
    } as never)

    expect(res.status).toBe(403)
    expect(issueInviteReset).not.toHaveBeenCalled()
    expect(await res.text()).not.toContain('token=')
  })

  test('POST /rbac/invitations/resend allows sendEmail false with invitations.create', async () => {
    const creator = {
      id: 'creator-1',
      type: 'human',
      authChannel: 'ba-admin-session',
      roles: [
        {
          name: 'Inviter',
          permissions: {
            collections: {
              invitations: { create: true, read: true, update: true },
            },
          },
        },
      ],
    }
    const issueInviteReset = mock(async () => ({
      invitationId: 'inv-4',
      expiresAt: '2099-01-01T00:00:00.000Z',
      inviteUrl: 'http://test/invite?token=abc',
    }))
    const payload = registerTestAccessSuite(
      {
        findByID: mock(async () => ({
          userId: 'u1',
          email: 'a@b.c',
          status: 'pending',
          authorizedRoleIds: ['role-1'],
        })),
        find: mock(async () => ({ docs: [{ id: 'role-1', name: 'Writer', permissions: {} }] })),
      },
      { invitations: { issue: issueInviteReset } }
    ) as unknown as Payload

    const handler = findHandler(API_PATH.invitations.resend, 'post')
    const res = await handler({
      user: creator,
      ...jsonRequestBody({ invitationId: 'inv-4', sendEmail: false }),
      payload,
    } as never)

    expect(res.status).toBe(200)
    expect(issueInviteReset).toHaveBeenCalled()
  })
})

describe('password-email per-source client IP', () => {
  function passwordEmailArgs(sourceAddress?: (request: Request) => string | undefined) {
    return async (headers: Headers) => {
      const requestPasswordEmail = mock(async () => ({ ok: true as const }))
      const handler = createPasswordEndpoints({
        usersSlug: 'users',
        sourceAddress,
      }).find((e) => e.path === API_PATH.users.requestPasswordEmail && e.method === 'post')?.handler
      if (!handler) throw new Error('missing request-password-email handler')
      const res = await handler({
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

  test('passes the host resolver value to the service', async () => {
    const resolver = mock((request: Request) => request.headers.get('x-edge-ip') ?? undefined)
    const args = await passwordEmailArgs(resolver)(new Headers({ 'x-edge-ip': '198.51.100.9' }))
    expect(args?.sourceAddress).toBe('198.51.100.9')
    expect(resolver).toHaveBeenCalledTimes(1)
  })

  test('passes no source when the host resolver returns undefined', async () => {
    const args = await passwordEmailArgs(() => undefined)(
      new Headers({ 'x-forwarded-for': '198.51.100.9' })
    )
    expect(args?.sourceAddress).toBeUndefined()
  })
})
