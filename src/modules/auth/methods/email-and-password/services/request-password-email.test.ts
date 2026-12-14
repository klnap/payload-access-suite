import { describe, expect, mock, spyOn, test } from 'bun:test'
import type { HostRuntimeDeps } from '../../../../../plugin/runtime/types'
import { createRequestPasswordEmail } from './request-password-email'

function baseHost(findDocs: unknown[]): HostRuntimeDeps {
  return {
    appName: 'test',
    baseURL: 'http://localhost:3000',
    adminRoute: '/admin',
    database: {} as HostRuntimeDeps['database'],
    trustedOrigins: ['http://localhost:3000'],
    authMethods: {
      emailAndPassword: true,
      loginOtp: false,
    },
    sendResetEmail: async () => {},
    sendSetPasswordEmail: async () => {},
    sendInviteEmail: async () => {},
    sendLoginOtpEmail: async () => {},
    loginOtp: { enabled: false },
    consumeRateLimit: async () => ({ allowed: true }),
    getPayload: async () =>
      ({
        config: { admin: { user: 'users' } },
        find: async () => ({ docs: findDocs }),
      }) as never,
  }
}

describe('requestPasswordEmail', () => {
  test('sends set-password email when user has no credential account', async () => {
    let kind: 'reset' | 'set' | null = null
    const host = baseHost([
      { id: 'u1', email: 'nopassword@example.com', isActive: true, provisioningStatus: 'none' },
    ])
    const facade = { findCredentialAccount: async () => null }
    const auth = {
      $context: Promise.resolve({
        internalAdapter: {
          findAccounts: async () => [],
        },
      }),
    }
    const request = createRequestPasswordEmail(host, facade as never, auth, {
      sendPasswordReset: async () => {
        kind = 'reset'
      },
      sendSetPassword: async () => {
        kind = 'set'
      },
    })

    await request({ email: 'nopassword@example.com' })
    expect(kind).toBe('set')
  })

  test('sends reset email when credential exists', async () => {
    let kind: 'reset' | 'set' | null = null
    const host = baseHost([
      { id: 'u1', email: 'pw@example.com', isActive: true, provisioningStatus: 'none' },
    ])
    const facade = { findCredentialAccount: async () => ({ id: 'acc' }) }
    const auth = {
      $context: Promise.resolve({
        internalAdapter: {
          findAccounts: async () => [{ providerId: 'credential' }],
        },
      }),
    }
    const request = createRequestPasswordEmail(host, facade as never, auth, {
      sendPasswordReset: async () => {
        kind = 'reset'
      },
      sendSetPassword: async () => {
        kind = 'set'
      },
    })

    await request({ email: 'pw@example.com' })
    expect(kind).toBe('reset')
  })

  test('mail send failure returns the same ok response as an unknown address', async () => {
    const host = baseHost([
      { id: 'u1', email: 'pw@example.com', isActive: true, provisioningStatus: 'none' },
    ])
    const facade = { findCredentialAccount: async () => ({ id: 'acc' }) }
    const auth = {
      $context: Promise.resolve({
        internalAdapter: { findAccounts: async () => [{ providerId: 'credential' }] },
      }),
    }
    const logged = spyOn(console, 'error').mockImplementation(() => {})
    const request = createRequestPasswordEmail(host, facade as never, auth, {
      sendPasswordReset: async () => {
        throw new Error('smtp down for pw@example.com')
      },
      sendSetPassword: async () => {},
    })

    const res = await request({ email: 'pw@example.com' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(res).toEqual({ ok: true })
    expect(logged).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(logged.mock.calls)).not.toContain('pw@example.com')
    logged.mockRestore()
  })

  test('does not wait for the mail send before responding', async () => {
    const host = baseHost([
      { id: 'u1', email: 'pw@example.com', isActive: true, provisioningStatus: 'none' },
    ])
    const facade = { findCredentialAccount: async () => ({ id: 'acc' }) }
    const auth = {
      $context: Promise.resolve({
        internalAdapter: { findAccounts: async () => [{ providerId: 'credential' }] },
      }),
    }
    const sendPasswordReset = mock(() => new Promise<never>(() => {}))
    const request = createRequestPasswordEmail(host, facade as never, auth, {
      sendPasswordReset,
      sendSetPassword: async () => {},
    })

    expect(await request({ email: 'pw@example.com' })).toEqual({ ok: true })
    expect(sendPasswordReset).toHaveBeenCalledTimes(1)
  })

  test('unknown and existing addresses run the same lookups', async () => {
    const countLookups = async (email: string, docs: unknown[], hasPassword = false) => {
      const calls = { find: 0, credential: 0, accounts: 0 }
      const host = baseHost(docs)
      host.getPayload = async () =>
        ({
          config: { admin: { user: 'users' } },
          find: async () => {
            calls.find += 1
            return { docs }
          },
        }) as never
      const facade = {
        findCredentialAccount: async () => {
          calls.credential += 1
          return hasPassword ? { id: 'credential-row' } : null
        },
      }
      const auth = {
        $context: Promise.resolve({
          internalAdapter: {
            findAccounts: async () => {
              calls.accounts += 1
              return []
            },
          },
        }),
      }
      const request = createRequestPasswordEmail(host, facade as never, auth, {
        sendPasswordReset: async () => {},
        sendSetPassword: async () => {},
      })
      expect(await request({ email })).toEqual({ ok: true })
      return calls
    }

    const unknown = await countLookups('nobody@example.com', [])
    const existing = await countLookups('nopassword@example.com', [
      { id: 'u1', email: 'nopassword@example.com', isActive: true, provisioningStatus: 'none' },
    ])
    const withPassword = await countLookups(
      'haspassword@example.com',
      [{ id: 'u2', email: 'haspassword@example.com', isActive: true, provisioningStatus: 'none' }],
      true
    )
    expect(unknown).toEqual({ find: 1, credential: 1, accounts: 1 })
    expect(existing).toEqual(unknown)
    expect(withPassword).toEqual(unknown)
  })
})
