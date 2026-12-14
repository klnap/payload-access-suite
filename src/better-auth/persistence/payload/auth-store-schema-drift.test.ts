import { describe, expect, test } from 'bun:test'
import { getAuthTables } from '@better-auth/core/db'
import { composeBetterAuthOptions } from '../../config/compose-auth-options'
import { buildAuthStoreSchemaOptions } from './auth-store-collections'

/**
 * The Auth Store collections are generated from `buildAuthStoreSchemaOptions`, while Better Auth runs on
 * the options `composeBetterAuthOptions` builds. If the two disagree about a model or a field, Better Auth
 * would read or write a column Payload never created.
 */

function stubHost(loginOtp: boolean) {
  return {
    betterAuthOptions: { secret: 's'.repeat(40), emailAndPassword: { enabled: true } },
    appName: 'Drift',
    baseURL: 'http://localhost:3000',
    adminRoute: '/admin',
    trustedOrigins: ['http://localhost:3000'],
    database: () => ({}),
    loginOtp: { enabled: loginOtp },
    authMethods: { emailAndPassword: true, loginOtp },
    consumeRateLimit: async () => ({ allowed: true }),
    sendResetEmail: async () => {},
    sendLoginOtpEmail: async () => {},
    getPayload: async () => ({}),
  } as never
}

function runtimeOptions(loginOtp: boolean) {
  return composeBetterAuthOptions({
    host: stubHost(loginOtp),
    acceptInvite: async () => ({}),
    completeSetPassword: async () => ({}),
    getAuthContext: () => ({ $context: Promise.resolve({ internalAdapter: {} as never }) }),
    getAuthHandler: () => async () => new Response(null),
  })
}

/** Model name -> sorted `field:type:required:unique`, ignoring the `user` model that lives in `users`. */
function shape(options: Parameters<typeof getAuthTables>[0]) {
  const tables = getAuthTables(options)
  const out: Record<string, string[]> = {}
  for (const [model, table] of Object.entries(tables)) {
    if (model === 'user' || model === 'rateLimit') continue
    out[model] = Object.entries(table.fields)
      .map(
        ([name, def]) =>
          `${name}:${String(def.type)}:${def.required !== false}:${Boolean(def.unique)}`
      )
      .sort()
  }
  return out
}

describe('Auth Store schema matches the runtime Better Auth options', () => {
  for (const loginOtp of [false, true]) {
    test(`login OTP ${loginOtp ? 'on' : 'off'}`, () => {
      const runtime = shape(runtimeOptions(loginOtp) as never)
      const stored = shape(buildAuthStoreSchemaOptions({ loginOtp }) as never)
      expect(runtime).toEqual(stored)
    })
  }
})
