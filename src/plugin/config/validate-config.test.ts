import { describe, expect, test } from 'bun:test'
import {
  createInvitationExpiresAt,
  DEFAULT_INVITATION_EXPIRES_IN,
  resolveInvitationExpiresIn,
} from '../../modules/invitations/domain/invitation-ttl'
import { toBetterAuthHostOptions } from './resolve-auth-config'
import {
  assertNoForbiddenHostAuthKeys,
  validateConfig,
  validateHostRuntime,
  validateSessionPolicy,
} from './validate-config'

describe('invitation expiry configuration', () => {
  test('defaults to one day and accepts a custom lifetime in seconds', () => {
    expect(DEFAULT_INVITATION_EXPIRES_IN).toBe(86_400)
    expect(resolveInvitationExpiresIn()).toBe(86_400)
    expect(resolveInvitationExpiresIn(120)).toBe(120)
  })

  test('rejects lifetimes that cannot produce valid dates', () => {
    expect(() => resolveInvitationExpiresIn(Number.MAX_SAFE_INTEGER)).toThrow(
      /invitations\.expiresIn/
    )
    const maxDateMs = 8_640_000_000_000_000
    expect(createInvitationExpiresAt(new Date(maxDateMs - 1000), 1).getTime()).toBe(maxDateMs)
    expect(() => createInvitationExpiresAt(new Date(maxDateMs - 999), 1)).toThrow(
      /invalid expiration date/
    )
    expect(() => createInvitationExpiresAt(new Date(Number.NaN), 1)).toThrow(
      /invalid expiration date/
    )
  })
})

describe('validateSessionPolicy', () => {
  test('defaults and rejects freshAge > expiresIn', () => {
    const d = validateSessionPolicy(undefined)
    expect(d.expiresIn).toBe(60 * 60 * 24 * 7)
    expect(() => validateSessionPolicy({ expiresIn: 100, freshAge: 200 })).toThrow(
      /freshAge must be <= expiresIn/
    )
  })

  test('rejects non-positive expiresIn', () => {
    expect(() => validateSessionPolicy({ expiresIn: 0 })).toThrow(/expiresIn must be > 0/)
  })
})

describe('assertNoForbiddenHostAuthKeys', () => {
  test('throws on reserved keys', () => {
    expect(() => assertNoForbiddenHostAuthKeys({ database: {} as never })).toThrow(
      /reserved auth key "database"/
    )
    expect(() => assertNoForbiddenHostAuthKeys({ secret: 'x' })).not.toThrow()
  })
})

describe('toBetterAuthHostOptions', () => {
  const secret = 's'.repeat(32)

  test('defaults email+password when auth is omitted', () => {
    const ba = toBetterAuthHostOptions({ secret })
    expect(ba.emailAndPassword?.enabled).toBe(true)
  })

  test('email/password remains enabled when customized', () => {
    const ba = toBetterAuthHostOptions({
      secret,
      auth: { emailAndPassword: { otp: true } },
    })
    expect(ba.emailAndPassword?.enabled).toBe(true)
  })

  test('invitation lifetime is not passed to Better Auth authentication lifetimes', () => {
    const ba = toBetterAuthHostOptions({
      secret: 's'.repeat(32),
      invitations: { expiresIn: 120 },
      session: { expiresIn: 3600 },
    })
    expect(ba.session?.expiresIn).toBe(3600)
    expect(ba).not.toHaveProperty('emailVerification')
    expect(ba).not.toHaveProperty('verification.expiresIn')
  })
})

describe('validateConfig', () => {
  const secret = 's'.repeat(32)

  test('requires secret length ≥ 32', () => {
    expect(() =>
      validateConfig({
        secret: 'short',
      })
    ).toThrow(/secret must be at least 32/)
    expect(() => validateConfig({ secret: 32 as never })).toThrow(/secret must be at least 32/)
  })

  test('rejects unknown JavaScript configuration instead of silently ignoring it', () => {
    expect(() => validateConfig({ secret, mystery: true } as never)).toThrow(
      /unsupported configuration option "mystery"/
    )
    expect(() =>
      validateConfig({ secret, auth: { emailAndPassword: { typo: true } } } as never)
    ).toThrow(/auth\.emailAndPassword contains an unsupported option/)
    expect(() => validateConfig({ secret, session: { cookieCache: {} } } as never)).toThrow(
      /session\.cookieCache is not configurable/
    )
    expect(() => validateConfig({ secret, auth: { emailAndPassword: null } } as never)).toThrow(
      /auth\.emailAndPassword must be an object/
    )
    expect(() =>
      validateConfig({ secret, session: { expiresIn: Number.POSITIVE_INFINITY } })
    ).toThrow(/session\.expiresIn must be a finite number/)
    expect(() =>
      validateConfig({ secret, permissions: { matrix: { resource: {} } } } as never)
    ).toThrow(/permissions\.matrix accepts only categories and resources/)
    expect(() => validateConfig({ secret, rateLimit: { clientIpHeader: '  ' } })).toThrow(
      /clientIpHeader must be a non-empty header name/
    )
    expect(() => validateConfig({ secret, email: { unexpected: true } } as never)).toThrow(
      /email contains an unsupported option/
    )
    expect(() => validateConfig({ secret, email: { fonts: {} } } as never)).toThrow(
      /email contains an unsupported option/
    )
    expect(() => validateConfig({ secret, admin: { users: false } } as never)).toThrow(
      /use admin\.accessHub/
    )
    expect(() => validateConfig({ secret, admin: { footer: { items: 'bad' } } } as never)).toThrow(
      /admin\.footer\.items must be an array/
    )
  })

  test('rejects attempts to disable the required human authentication method', () => {
    expect(() =>
      validateConfig({ secret, auth: { emailAndPassword: { enabled: false } } as never })
    ).toThrow(/emailAndPassword cannot be disabled/)
  })

  test('accepts minimal configuration and rejects obsolete public configuration paths', () => {
    expect(() => validateConfig({ secret })).not.toThrow()
    const obsolete = [
      ['methods', 'auth'],
      ['modules', 'top-level capability options'],
      ['invitationExpiresIn', 'invitations.expiresIn'],
      ['throttling', 'rateLimit'],
      ['register', 'permissions.models'],
      ['models', 'permissions.models'],
      ['registerExtensions', 'permissions.extensions'],
      ['categories', 'permissions.matrix.categories'],
      ['resources', 'permissions.matrix.resources'],
      ['translations', 'PayloadConfig.i18n.translations'],
      ['users', 'PayloadConfig.admin.user and collections'],
    ] as const
    for (const [key, replacement] of obsolete) {
      expect(() => validateConfig({ secret, [key]: {} } as never)).toThrow(replacement)
    }
  })

  test('requires boolean OTP and rejects removed options', () => {
    expect(() =>
      validateConfig({ secret, auth: { emailAndPassword: { otp: true } } })
    ).not.toThrow()
    expect(() =>
      validateConfig({ secret, auth: { emailAndPassword: { otp: {} } } } as never)
    ).toThrow(/otp must be a boolean/)
    expect(() =>
      validateConfig({ secret, auth: { emailAndPassword: { forgotPassword: false } } } as never)
    ).toThrow(/unsupported option/)
    expect(() => validateConfig({ secret, auth: { passkey: true } } as never)).toThrow(
      /unsupported authentication method/
    )
  })

  test('validates invitation duration and optional capability types', () => {
    expect(() =>
      validateConfig({ secret, invitations: { expiresIn: 86_400 }, apiTokens: false })
    ).not.toThrow()
    for (const expiresIn of [0, -1, 1.5, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER]) {
      expect(() => validateConfig({ secret, invitations: { expiresIn } })).toThrow()
    }
    expect(() => validateConfig({ secret, invitations: {} })).not.toThrow()
    expect(() => validateConfig({ secret, apiTokens: 'false' } as never)).toThrow(
      /apiTokens must be a boolean/
    )
  })
})

describe('validateHostRuntime', () => {
  test('requires core deps and rejects wildcard origins', () => {
    expect(() => validateHostRuntime({} as never)).toThrow(/database required/)
    expect(() =>
      validateHostRuntime({
        database: {},
        getPayload: async () => ({}),
        withAdvisoryLocks: async (_locks: unknown, fn: () => unknown) => fn(),
        dbNow: async () => new Date(),
        baseURL: 'http://127.0.0.1:4000',
        trustedOrigins: ['*'],
        appName: 'x',
        betterAuthOptions: { secret: 's'.repeat(32) },
      } as never)
    ).toThrow(/must not include \*/)
  })
})
