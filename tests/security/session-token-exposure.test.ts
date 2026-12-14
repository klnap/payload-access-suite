import { describe, expect, mock, test } from 'bun:test'
import type { Payload } from 'payload'
import { canListUserSessions } from '../../src/modules/sessions/access/can-manage-user-sessions'
import {
  presentSessions,
  type RawAuthSession,
} from '../../src/modules/sessions/domain/present-sessions'
import { createSessionsService } from '../../src/modules/sessions/services/create-sessions-service'
import { API_PATH } from '../../src/shared/paths/api-paths'
import { jsonRequestBody } from '../helpers/json-request-body'

const { createSessionEndpoints } = await import('../../src/modules/sessions/endpoints/sessions')

const usersUpdateRole = {
  name: 'Editor',
  permissions: { collections: { users: { read: true, update: true } } },
}
const usersReadRole = {
  name: 'Reader',
  permissions: { collections: { users: { read: true } } },
}

const superAdmin = {
  id: 'super-admin-1',
  type: 'human',
  authChannel: 'ba-admin-session',
  roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }],
} as never
const editor = {
  id: 'ed-1',
  type: 'human',
  authChannel: 'ba-admin-session',
  roles: [usersUpdateRole],
} as never
const reader = {
  id: 'rd-1',
  type: 'human',
  authChannel: 'ba-admin-session',
  roles: [usersReadRole],
} as never

const peerEditor = { id: 'ed-2', roles: [usersUpdateRole] }
const superAdminTarget = {
  id: 'super-admin-2',
  roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }],
}
const roleless = { id: 'empty-1', roles: [] }

const rawRows: RawAuthSession[] = [
  {
    id: 'sess-a',
    token: 'SECRET-TOKEN-A',
    userId: 'ed-2',
    expiresAt: new Date(Date.now() + 3_600_000),
    createdAt: new Date(),
    updatedAt: new Date(),
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Firefox/120.0',
  },
]

describe('session tokens are never serialized into API or document output', () => {
  test('presentSessions omits the bearer token, keeping the opaque id', () => {
    const [view] = presentSessions(rawRows, null)
    expect(view?.id).toBe('sess-a')
    expect('token' in (view as object)).toBe(false)
    expect(JSON.stringify(view)).not.toContain('SECRET-TOKEN-A')
  })

  test('isCurrent is still computed server-side without exposing the token', () => {
    const [view] = presentSessions(rawRows, 'SECRET-TOKEN-A')
    expect(view?.isCurrent).toBe(true)
    expect(JSON.stringify(view)).not.toContain('SECRET-TOKEN-A')
  })
})

describe('session listing authorization (horizontal and vertical)', () => {
  test('self can list own sessions', () => {
    expect(
      canListUserSessions({ actor: editor, targetUserId: 'ed-1', usersCollectionSlug: 'users' })
    ).toBe(true)
  })

  test('same-level editor can list a peer within ceiling', () => {
    expect(
      canListUserSessions({
        actor: editor,
        targetUserId: 'ed-2',
        usersCollectionSlug: 'users',
        target: peerEditor,
      })
    ).toBe(true)
  })

  test('horizontal: reader without users.update cannot list a peer', () => {
    expect(
      canListUserSessions({
        actor: reader,
        targetUserId: 'ed-1',
        usersCollectionSlug: 'users',
        target: { id: 'ed-1', roles: [usersUpdateRole] },
      })
    ).toBe(false)
  })

  test('vertical: editor cannot list a Super Admin account sessions', () => {
    expect(
      canListUserSessions({
        actor: editor,
        targetUserId: 'super-admin-2',
        usersCollectionSlug: 'users',
        target: superAdminTarget,
      })
    ).toBe(false)
  })

  test('roleless target: ordinary editor is denied', () => {
    expect(
      canListUserSessions({
        actor: editor,
        targetUserId: 'empty-1',
        usersCollectionSlug: 'users',
        target: roleless,
      })
    ).toBe(false)
  })

  test('roleless target: Super Admin may still list (administrative recovery)', () => {
    expect(
      canListUserSessions({
        actor: superAdmin,
        targetUserId: 'empty-1',
        usersCollectionSlug: 'users',
        target: roleless,
      })
    ).toBe(true)
  })

  test('revoke follows the same rules as listing', () => {
    expect(
      canListUserSessions({
        actor: editor,
        targetUserId: 'empty-1',
        usersCollectionSlug: 'users',
        target: roleless,
      })
    ).toBe(false)
    expect(
      canListUserSessions({
        actor: editor,
        targetUserId: 'super-admin-2',
        usersCollectionSlug: 'users',
        target: superAdminTarget,
      })
    ).toBe(false)
  })
})

describe('revoke by opaque session id', () => {
  function makeService(rows: RawAuthSession[]) {
    const deleteSession = mock(async () => {})
    const findSession = mock(async () => null)
    const listSessions = mock(async (userId: string) => rows.filter((r) => r.userId === userId))
    const auth = {
      api: { getSession: async () => null },
      $context: Promise.resolve({
        internalAdapter: { listSessions, findSession, deleteSession },
      }),
    }
    return { service: createSessionsService(auth), deleteSession, listSessions }
  }

  test('revokes the target-owned session resolved server-side (no token from client)', async () => {
    const { service, deleteSession } = makeService(rawRows)
    await service.revokeSessionForUser({ targetUserId: 'ed-2', sessionId: 'sess-a' })
    expect(deleteSession).toHaveBeenCalledWith('SECRET-TOKEN-A')
  })

  test('cross-user: a session id belonging to another user is rejected', async () => {
    const { service, deleteSession } = makeService(rawRows)
    await expect(
      service.revokeSessionForUser({ targetUserId: 'ed-1', sessionId: 'sess-a' })
    ).rejects.toThrow('Session not found')
    expect(deleteSession).not.toHaveBeenCalled()
  })

  test('unknown session id is rejected without deleting anything', async () => {
    const { service, deleteSession } = makeService(rawRows)
    await expect(
      service.revokeSessionForUser({ targetUserId: 'ed-2', sessionId: 'nope' })
    ).rejects.toThrow('Session not found')
    expect(deleteSession).not.toHaveBeenCalled()
  })

  test('neither sessionId nor token is rejected', async () => {
    const { service } = makeService(rawRows)
    await expect(service.revokeSessionForUser({ targetUserId: 'ed-2' })).rejects.toThrow(
      'Session not found'
    )
  })
})

describe('revoke endpoint contract', () => {
  const endpoints = createSessionEndpoints('users')
  const revoke = endpoints.find(
    (e) => e.path === API_PATH.sessions.revoke && e.method === 'post'
  )?.handler
  if (!revoke) throw new Error('missing sessions revoke handler')

  test('rejects a request that identifies no session', async () => {
    const res = await revoke({
      user: superAdmin,
      ...jsonRequestBody({ userId: 'ed-2' }),
      payload: {} as Payload,
    } as never)
    expect(res.status).toBe(400)
  })

  test('anonymous callers are rejected before any lookup', async () => {
    const res = await revoke({
      user: null,
      ...jsonRequestBody({ sessionId: 'sess-a' }),
      payload: {} as Payload,
    } as never)
    expect(res.status).toBe(401)
  })
})
