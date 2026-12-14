import { describe, expect, mock, test } from 'bun:test'
import type { Payload } from 'payload'
import { ACCOUNT_API_PATH } from '../../src/shared/paths/account-api-paths'
import { jsonRequestBody } from '../helpers/json-request-body'
import { registerTestAccessSuite } from '../helpers/register-test-access-suite'

const { createAccountEndpoints } = await import('../../src/modules/account/endpoints/account')

const linkPassword = createAccountEndpoints(true).find(
  (e) => e.path === ACCOUNT_API_PATH.link.password && e.method === 'post'
)?.handler

if (!linkPassword) throw new Error('missing link.password handler')

const passwordlessSuperAdmin = {
  id: 'super-admin-1',
  type: 'human',
  authChannel: 'ba-admin-session',
  roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }],
}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60 * 1000).toISOString()
const STRONG = 'Aa1!aaaaaaaaaaaa'

function call(
  listUserSessions: () => Promise<unknown>,
  opts: { user?: unknown; password?: string } = {}
) {
  const setPassword = mock(async () => ({ status: true }))
  const payload = registerTestAccessSuite(
    {},
    { sessions: { list: listUserSessions }, passwords: { set: setPassword } }
  ) as unknown as Payload
  const run = linkPassword!({
    user: opts.user === undefined ? passwordlessSuperAdmin : opts.user,
    ...jsonRequestBody(
      { password: opts.password ?? STRONG },
      new Headers({ cookie: 'session_token=stolen' })
    ),
    payload,
  } as never)
  return { run, setPassword }
}

describe('link.password requires a recent sign-in on the current session (M4)', () => {
  test('stale session (hijack scenario) is rejected with REAUTH_REQUIRED; no password set', async () => {
    const { run, setPassword } = call(async () => [
      { id: 's1', isCurrent: true, createdAt: minutesAgo(45) },
    ])
    const res = await run
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'REAUTH_REQUIRED' })
    expect(setPassword).not.toHaveBeenCalled()
  })

  test('missing current session is rejected', async () => {
    const { run, setPassword } = call(async () => [])
    expect((await run).status).toBe(403)
    expect(setPassword).not.toHaveBeenCalled()
  })

  test('a fresh session that is not the current one does not count', async () => {
    const { run, setPassword } = call(async () => [
      { id: 's1', isCurrent: true, createdAt: minutesAgo(30) },
      { id: 's2', isCurrent: false, createdAt: minutesAgo(1) },
    ])
    expect((await run).status).toBe(403)
    expect(setPassword).not.toHaveBeenCalled()
  })

  test('session lookup failure fails closed', async () => {
    const { run, setPassword } = call(async () => {
      throw new Error('auth unavailable')
    })
    expect((await run).status).toBe(403)
    expect(setPassword).not.toHaveBeenCalled()
  })

  test('fresh current session links the password for the signed-in user only', async () => {
    const { run, setPassword } = call(async () => [
      { id: 's1', isCurrent: true, createdAt: minutesAgo(3) },
    ])
    const res = await run
    expect(res.status).toBe(200)
    expect(setPassword).toHaveBeenCalledWith({ userId: 'super-admin-1', password: STRONG })
  })

  test('existing validation is preserved: weak password still rejected on a fresh session', async () => {
    const { run, setPassword } = call(
      async () => [{ id: 's1', isCurrent: true, createdAt: minutesAgo(1) }],
      { password: 'short' }
    )
    expect((await run).status).toBe(400)
    expect(setPassword).not.toHaveBeenCalled()
  })

  test('anonymous caller is rejected before any session lookup', async () => {
    const listUserSessions = mock(async () => [])
    const { run, setPassword } = call(listUserSessions, { user: null })
    expect((await run).status).toBe(401)
    expect(listUserSessions).not.toHaveBeenCalled()
    expect(setPassword).not.toHaveBeenCalled()
  })
})
