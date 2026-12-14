import { describe, expect, test } from 'bun:test'
import {
  createLoginOtpEnforcement,
  isCredentialSignInPath,
  isOtherSessionIssuingPath,
  refuseUnchallengedSession,
  requireTwoFactorOnNewSession,
} from './login-otp-enforcement'

type Session = {
  session: Record<string, unknown>
  user: { id: string; twoFactorEnabled?: boolean }
}

function fakeCtx(newSession: Session | null) {
  const updates: Array<{ id: string; data: unknown }> = []
  const set: unknown[] = []
  const ctx = {
    context: {
      newSession,
      internalAdapter: {
        updateUser: async (id: string, data: { twoFactorEnabled: boolean }) => {
          updates.push({ id, data })
          return { id, twoFactorEnabled: data.twoFactorEnabled }
        },
        deleteSession: async () => {},
      },
      setNewSession: (session: unknown) => {
        set.push(session)
      },
    },
  }
  return { ctx, updates, set }
}

describe('isCredentialSignInPath', () => {
  test('matches the Better Auth credential sign-in paths only', () => {
    expect(isCredentialSignInPath('/sign-in/email')).toBe(true)
    expect(isCredentialSignInPath('/sign-in/username')).toBe(true)
    expect(isCredentialSignInPath('/sign-in/phone-number')).toBe(true)
    expect(isCredentialSignInPath('/get-session')).toBe(false)
    expect(isCredentialSignInPath('/two-factor/verify-otp')).toBe(false)
  })
})

describe('requireTwoFactorOnNewSession', () => {
  test('flag already true: no-op', async () => {
    const session = { session: { token: 't' }, user: { id: 'u1', twoFactorEnabled: true } }
    const { ctx, updates, set } = fakeCtx(session)
    await requireTwoFactorOnNewSession(ctx)
    expect(updates).toHaveLength(0)
    expect(set).toHaveLength(0)
  })

  test('flag false: persists twoFactorEnabled and swaps the in-flight session user', async () => {
    const session = { session: { token: 't' }, user: { id: 'u1', twoFactorEnabled: false } }
    const { ctx, updates, set } = fakeCtx(session)
    await requireTwoFactorOnNewSession(ctx)
    expect(updates).toEqual([{ id: 'u1', data: { twoFactorEnabled: true } }])
    expect(set).toEqual([{ session: { token: 't' }, user: { id: 'u1', twoFactorEnabled: true } }])
  })

  test('no new session (failed sign-in): no-op', async () => {
    const { ctx, updates, set } = fakeCtx(null)
    await requireTwoFactorOnNewSession(ctx)
    expect(updates).toHaveLength(0)
    expect(set).toHaveLength(0)
  })
})

describe('createLoginOtpEnforcement', () => {
  test('registers an after hook for credential sign-in only', () => {
    const plugin = createLoginOtpEnforcement()
    const hook = plugin.hooks?.after?.[0]
    expect(hook).toBeDefined()
    expect(hook?.matcher({ path: '/sign-in/email' } as never)).toBe(true)
    expect(hook?.matcher({ path: '/two-factor/send-otp' } as never)).toBe(false)
  })
})

describe('requireTwoFactorOnNewSession failure', () => {
  test('a failed flag write deletes the password-step session and rethrows', async () => {
    const deleted: string[] = []
    const set: unknown[] = []
    const ctx = {
      context: {
        newSession: { session: { token: 'tok' }, user: { id: 'u1', twoFactorEnabled: false } },
        internalAdapter: {
          updateUser: async () => {
            throw new Error('db down')
          },
          deleteSession: async (token: string) => {
            deleted.push(token)
          },
        },
        setNewSession: (session: unknown) => {
          set.push(session)
        },
      },
    }
    await expect(requireTwoFactorOnNewSession(ctx)).rejects.toThrow('db down')
    expect(deleted).toEqual(['tok'])
    expect(set).toHaveLength(0)
  })
})

describe('no session outside credential sign-in and the second factor', () => {
  test.each([
    '/sign-up/email',
    '/magic-link/verify',
    '/verify-email',
    '/callback/github',
    '/update-user',
    '/sign-in/anonymous',
  ])('%s is guarded', (path) => {
    expect(isOtherSessionIssuingPath(path)).toBe(true)
  })

  test.each([
    '/sign-in/email',
    '/two-factor/verify-otp',
    '/two-factor/verify-totp',
    '/get-session',
    '/change-password',
  ])('%s is not guarded by this hook', (path) => {
    expect(isOtherSessionIssuingPath(path)).toBe(false)
  })

  test('a session left behind by another endpoint is deleted and refused', async () => {
    const deleted: string[] = []
    const cleared: unknown[] = []
    const ctx = {
      context: {
        newSession: { session: { token: 'tok' }, user: { id: 'u1', twoFactorEnabled: false } },
        internalAdapter: {
          updateUser: async () => ({}),
          deleteSession: async (token: string) => {
            deleted.push(token)
          },
        },
        setNewSession: (value: unknown) => {
          cleared.push(value)
        },
      },
    }
    await expect(refuseUnchallengedSession(ctx as never)).rejects.toThrow(/one-time code/)
    expect(deleted).toEqual(['tok'])
    expect(cleared).toEqual([null])
  })

  test('endpoints that leave no session are untouched', async () => {
    await expect(
      refuseUnchallengedSession({
        context: {
          newSession: null,
          internalAdapter: { updateUser: async () => ({}), deleteSession: async () => {} },
          setNewSession: () => {},
        },
      } as never)
    ).resolves.toBeUndefined()
  })
})
