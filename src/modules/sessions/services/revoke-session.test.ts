import { describe, expect, mock, test } from 'bun:test'
import { createSessionsService } from './create-sessions-service'

describe('revokeSessionForUser invalidates token', () => {
  test('deletes the target-owned session token resolved from its session id', async () => {
    const deleteSession = mock(async () => {})
    const listSessions = mock(async () => [{ id: 'sess-1', token: 'tok-1', userId: 'user-1' }])

    const auth = {
      api: { getSession: async () => null },
      $context: Promise.resolve({
        internalAdapter: { listSessions, deleteSession },
      }),
    }

    const service = createSessionsService(auth)
    await service.revokeSessionForUser({ targetUserId: 'user-1', sessionId: 'sess-1' })

    expect(listSessions).toHaveBeenCalledWith('user-1', { onlyActiveSessions: true })
    expect(deleteSession).toHaveBeenCalledWith('tok-1')
  })

  test('session owned by another user skips deleteSession', async () => {
    const deleteSession = mock(async () => {})
    const listSessions = mock(async () => [{ id: 'sess-1', token: 'tok-1', userId: 'other-user' }])

    const auth = {
      api: { getSession: async () => null },
      $context: Promise.resolve({
        internalAdapter: { listSessions, deleteSession },
      }),
    }

    const service = createSessionsService(auth)
    await expect(
      service.revokeSessionForUser({ targetUserId: 'user-1', sessionId: 'sess-1' })
    ).rejects.toThrow('Session not found')
    expect(deleteSession).not.toHaveBeenCalled()
  })
})
