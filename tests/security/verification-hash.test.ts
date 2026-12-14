import { describe, expect, test } from 'bun:test'
import { composeBetterAuthOptions } from '../../src/better-auth/config/compose-auth-options'

function productionOptions() {
  return composeBetterAuthOptions({
    host: {
      betterAuthOptions: { secret: 's'.repeat(40), emailAndPassword: { enabled: true } },
      appName: 'Hash',
      baseURL: 'http://localhost:3000',
      adminRoute: '/admin',
      trustedOrigins: ['http://localhost:3000'],
      database: () => ({}),
      loginOtp: { enabled: true },
      authMethods: { emailAndPassword: true, loginOtp: true },
      consumeRateLimit: async () => ({ allowed: true }),
      sendResetEmail: async () => {},
      sendLoginOtpEmail: async () => {},
      getPayload: async () => ({}),
    } as never,
    acceptInvite: async () => ({}),
    completeSetPassword: async () => ({}),
    getAuthContext: () => ({ $context: Promise.resolve({ internalAdapter: {} as never }) }),
    getAuthHandler: () => async () => new Response(null),
  })
}

describe('verification identifiers are hashed in the production configuration', () => {
  test('only the two-factor and trusted-device families are stored in plain text', () => {
    const storeIdentifier = productionOptions().verification?.storeIdentifier as {
      default: string
      overrides: Record<string, string>
    }
    // Reset, set-password and invitation tokens fall under the hashed default: the database alone cannot
    // recover a redeemable token. A change here must be a deliberate, reviewed decision.
    expect(storeIdentifier.default).toBe('hashed')
    expect(storeIdentifier.overrides).toEqual({ '2fa-': 'plain', 'trust-device-': 'plain' })
  })
})
