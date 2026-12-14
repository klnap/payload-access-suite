import { describe, expect, mock, test } from 'bun:test'
import type { Payload } from 'payload'
import { setRegisteredHost } from '../../src/payload/context/host-registry'
import type { HostRuntimeDeps } from '../../src/plugin/runtime/types'
import { API_PATH } from '../../src/shared/paths/api-paths'
import { jsonRequestBody } from '../helpers/json-request-body'
import { registerTestAccessSuite } from '../helpers/register-test-access-suite'

const { createSessionEndpoints } = await import('../../src/modules/sessions/endpoints/sessions')

const revoke = createSessionEndpoints('users').find(
  (e) => e.path === API_PATH.sessions.revoke && e.method === 'post'
)?.handler

if (!revoke) throw new Error('missing sessions revoke handler')

const usersUpdate = {
  name: 'Editor',
  permissions: { collections: { users: { read: true, update: true } } },
}
const usersRead = {
  name: 'Reader',
  permissions: { collections: { users: { read: true } } },
}

const human = (id: string, roles: unknown[]) => ({
  id,
  type: 'human',
  authChannel: 'ba-admin-session',
  roles,
})

const editor = human('ed-1', [usersUpdate])
const reader = human('rd-1', [usersRead])
const superAdmin = human('super-admin-1', [{ name: 'Super Admin', pasSystemRole: 'super-admin' }])

const targets: Record<string, unknown> = {
  'ed-2': { id: 'ed-2', roles: [usersUpdate] },
  'super-admin-2': {
    id: 'super-admin-2',
    roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }],
  },
  'empty-1': { id: 'empty-1', roles: [] },
}

function makePayload() {
  const revokeUserSession = mock(async () => ({ ok: true as const }))
  const findByID = mock(async ({ id }: { id: string }) => {
    const doc = targets[id]
    if (!doc) throw Object.assign(new Error('Not Found'), { status: 404 })
    return doc
  })
  const payload = registerTestAccessSuite(
    { config: { admin: { user: 'users' }, collections: [{ slug: 'users' }] }, findByID },
    { sessions: { revoke: revokeUserSession } }
  )
  setRegisteredHost(
    payload as unknown as Payload,
    {
      withAdvisoryLocks: async (_locks, operation) => operation(),
    } as HostRuntimeDeps
  )
  return { payload: payload as never, revokeUserSession, findByID }
}

/** Runs the production revoke endpoint and maps its HTTP outcome to the authorization result. */
async function attempt(actor: unknown, targetUserId: string) {
  const ctx = makePayload()
  const res = await revoke({
    user: actor,
    payload: ctx.payload,
    ...jsonRequestBody({ sessionId: 'sess-1', userId: targetUserId }),
  } as never)
  const result =
    res.status === 200
      ? ('ok' as const)
      : res.status === 401
        ? 'Unauthorized'
        : res.status === 403
          ? 'Forbidden'
          : `status ${res.status}`
  return { result, ...ctx }
}

describe('session revoke authorization through the production endpoint (M1)', () => {
  test('anonymous caller is rejected and nothing is revoked', async () => {
    const { result, revokeUserSession } = await attempt(null, 'super-admin-2')
    expect(result).toBe('Unauthorized')
    expect(revokeUserSession).not.toHaveBeenCalled()
  })

  test('user without an admin session channel is rejected', async () => {
    const { result } = await attempt({ id: 'ed-1', roles: [usersUpdate] }, 'ed-2')
    expect(result).toBe('Unauthorized')
  })

  test('vertical: non-Super Admin admin cannot revoke a Super Admin session', async () => {
    const { result, revokeUserSession } = await attempt(editor, 'super-admin-2')
    expect(result).toBe('Forbidden')
    expect(revokeUserSession).not.toHaveBeenCalled()
  })

  test('roleless target is reserved for Super Admin', async () => {
    expect((await attempt(editor, 'empty-1')).result).toBe('Forbidden')
    expect((await attempt(superAdmin, 'empty-1')).result).toBe('ok')
  })

  test('horizontal: reader without users.update cannot revoke a peer', async () => {
    const { result, revokeUserSession } = await attempt(reader, 'ed-2')
    expect(result).toBe('Forbidden')
    expect(revokeUserSession).not.toHaveBeenCalled()
  })

  test('unknown target is denied', async () => {
    expect((await attempt(editor, 'missing')).result).toBe('Forbidden')
  })

  test('authorized peer revoke passes the opaque session id, never a token', async () => {
    const { result, revokeUserSession } = await attempt(editor, 'ed-2')
    expect(result).toBe('ok')
    expect(revokeUserSession).toHaveBeenCalledWith({ targetUserId: 'ed-2', sessionId: 'sess-1' })
  })

  test('self revoke does not need a target lookup', async () => {
    const { result, findByID } = await attempt(editor, 'ed-1')
    expect(result).toBe('ok')
    expect(findByID).not.toHaveBeenCalled()
  })

  test('empty session id is rejected before any authorization work', async () => {
    const ctx = makePayload()
    const res = await revoke({
      user: editor,
      payload: ctx.payload,
      ...jsonRequestBody({ sessionId: '  ', userId: 'ed-2' }),
    } as never)
    expect(res.status).toBe(400)
    expect(ctx.revokeUserSession).not.toHaveBeenCalled()
  })
})

describe('POST /api/access-suite/sessions/revoke endpoint authorization', () => {
  const endpointPayload = (target: unknown) => {
    const payload = {
      findByID: async ({ collection }: { collection: string }) =>
        collection === 'users' ? target : null,
      find: async () => ({ docs: [] }),
    } as never
    setRegisteredHost(
      payload as Payload,
      {
        withAdvisoryLocks: async (_locks, operation) => operation(),
      } as HostRuntimeDeps
    )
    return payload
  }

  test('editor cannot revoke a session of a Super Admin account (vertical)', async () => {
    const res = await revoke({
      user: editor,
      ...jsonRequestBody({ sessionId: 'sess-superAdmin', userId: 'super-admin-2' }),
      payload: endpointPayload(targets['super-admin-2']),
    } as never)
    expect(res.status).toBe(403)
  })

  test('reader cannot revoke a session of a peer without the ceiling check (horizontal)', async () => {
    const res = await revoke({
      user: reader,
      ...jsonRequestBody({ sessionId: 'sess-peer', userId: 'ed-2' }),
      payload: endpointPayload(targets['ed-2']),
    } as never)
    expect(res.status).toBe(403)
  })

  test('own session (no userId) is not rejected by authorization', async () => {
    const res = await revoke({
      user: editor,
      ...jsonRequestBody({ sessionId: 'sess-own' }),
      payload: endpointPayload(null),
    } as never)
    // Authorized as self; the service then fails against the fake Payload, but never 403.
    expect(res.status).not.toBe(403)
  })
})
