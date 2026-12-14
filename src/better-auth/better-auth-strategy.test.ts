import { expect, test } from 'bun:test'
import { createBetterAuthStrategy } from './strategy'

test('administrative session loads its user and roles without pagination counts', async () => {
  const strategy = createBetterAuthStrategy({
    getAuth: () => ({
      api: {
        getSession: async ({ query }) => {
          expect(query).toEqual({ disableRefresh: true, disableCookieCache: true })
          return {
            session: { id: 'session', userId: 'admin' },
            user: { id: 'admin', email: 'admin@example.test' },
          }
        },
      },
    }),
  })
  const lookups: {
    collection: string
    pagination?: boolean
    select?: Record<string, boolean>
  }[] = []
  const result = await strategy.authenticate({
    headers: new Headers(),
    payload: {
      find: async (options: (typeof lookups)[number]) => {
        lookups.push(options)
        return {
          docs:
            options.collection === 'users'
              ? [
                  {
                    id: 'admin',
                    email: 'admin@example.test',
                    isActive: true,
                    provisioningStatus: 'none',
                    pasSessionGeneration: 'gen-1',
                    roles: ['role'],
                  },
                ]
              : [{ id: 'role', name: 'Super Admin', pasSystemRole: 'super-admin' }],
        }
      },
      findByID: async () => ({ pasSessionGeneration: 'gen-1' }),
    },
  } as Parameters<typeof strategy.authenticate>[0])

  expect(result.user).toMatchObject({ id: 'admin', roles: [{ pasSystemRole: 'super-admin' }] })
  expect(lookups.map(({ collection, pagination }) => [collection, pagination])).toEqual([
    ['users', false],
    ['roles', false],
  ])
  expect(lookups[1]?.select).toEqual({
    id: true,
    name: true,
    pasSystemRole: true,
    permissions: true,
  })
})

test('X-Payload-Service-Token is not a credential and grants no user', async () => {
  const strategy = createBetterAuthStrategy({
    getAuth: () => ({
      api: { getSession: async () => null },
    }),
  })
  const result = await strategy.authenticate({
    headers: new Headers({ 'x-payload-service-token': 'a-former-static-secret-value-000' }),
    payload: { find: async () => ({ docs: [] }) },
  } as Parameters<typeof strategy.authenticate>[0])

  expect(result.user).toBeNull()
})

test('no Better Auth session (for example a pending OTP challenge) stays anonymous', async () => {
  const strategy = createBetterAuthStrategy({
    getAuth: () => ({
      api: { getSession: async () => null },
    }),
  })
  const result = await strategy.authenticate({
    headers: new Headers({ cookie: 'two_factor=pending' }),
    payload: { find: async () => ({ docs: [] }) },
  } as Parameters<typeof strategy.authenticate>[0])

  expect(result.user).toBeNull()
})

test('a session from an earlier user generation stays invalid after reactivation', async () => {
  const makeStrategy = () =>
    createBetterAuthStrategy({
      getAuth: () => ({
        api: {
          getSession: async () => ({
            session: { id: 'session', userId: 'admin' },
            user: { id: 'admin', email: 'admin@example.test' },
          }),
        },
      }),
    })
  const authenticate = (
    strategy: ReturnType<typeof createBetterAuthStrategy>,
    storedGeneration: string
  ) =>
    strategy.authenticate({
      headers: new Headers(),
      payload: {
        find: async (options: { collection: string }) => ({
          docs:
            options.collection === 'users'
              ? [
                  {
                    id: 'admin',
                    email: 'admin@example.test',
                    isActive: true,
                    provisioningStatus: 'none',
                    pasSessionGeneration: 'generation-2',
                    roles: [],
                  },
                ]
              : [],
        }),
        findByID: async () => ({ pasSessionGeneration: storedGeneration }),
      },
    } as Parameters<ReturnType<typeof createBetterAuthStrategy>['authenticate']>[0])

  const oldSession = await authenticate(makeStrategy(), 'generation-1')
  expect(oldSession.user).toBeNull()

  const newSession = await authenticate(makeStrategy(), 'generation-2')
  expect(newSession.user).toMatchObject({ id: 'admin', isActive: true })
  expect(newSession.user).not.toHaveProperty('pasSessionGeneration')
})

function sessionStrategy(calls: { count: number }) {
  return createBetterAuthStrategy({
    getAuth: () => ({
      api: {
        getSession: async () => {
          calls.count += 1
          return {
            session: { id: 'session', userId: 'admin' },
            user: { id: 'admin', email: 'admin@example.test' },
          }
        },
      },
    }),
  })
}

const CSRF_PAYLOAD = {
  config: { csrf: ['https://app.example.test'] },
  find: async (options: { collection: string }) => ({
    docs:
      options.collection === 'users'
        ? [
            {
              id: 'admin',
              email: 'admin@example.test',
              isActive: true,
              provisioningStatus: 'none',
              pasSessionGeneration: 'gen-1',
              roles: ['role'],
            },
          ]
        : [{ id: 'role', name: 'Super Admin', pasSystemRole: 'super-admin' }],
  }),
  findByID: async () => ({ pasSessionGeneration: 'gen-1' }),
}

test('a session cookie from an origin outside the csrf allowlist authenticates nobody', async () => {
  const calls = { count: 0 }
  const result = await sessionStrategy(calls).authenticate({
    headers: new Headers({ origin: 'https://evil.example.test', cookie: 'session_token=dummy' }),
    payload: CSRF_PAYLOAD,
  } as never)
  expect(result.user).toBeNull()
  expect(calls.count).toBe(0)
})

test('an Authorization header does not exempt a cookie from an origin outside the allowlist', async () => {
  const calls = { count: 0 }
  const result = await sessionStrategy(calls).authenticate({
    headers: new Headers({
      origin: 'https://evil.example.test',
      cookie: 'session_token=dummy',
      authorization: 'Bearer garbage',
    }),
    payload: CSRF_PAYLOAD,
  } as never)
  expect(result.user).toBeNull()
  expect(calls.count).toBe(0)
})

test('allowlisted origins (any spelling), requests without an origin and cookie-less Authorization still authenticate', async () => {
  const payload = { ...CSRF_PAYLOAD, config: { csrf: ['https://App.Example.test/'] } }
  for (const headers of [
    { origin: 'https://app.example.test', cookie: 'session_token=dummy' },
    { cookie: 'session_token=dummy' },
    { origin: 'https://other.example.test', authorization: 'Bearer dummy' },
  ]) {
    const calls = { count: 0 }
    const result = await sessionStrategy(calls).authenticate({
      headers: new Headers(headers),
      payload,
    } as never)
    expect(result.user).toMatchObject({ id: 'admin' })
    expect(calls.count).toBe(1)
  }
})

test('a scheme-less allowlist entry never admits the opaque Origin null', async () => {
  const calls = { count: 0 }
  const result = await sessionStrategy(calls).authenticate({
    headers: new Headers({ origin: 'null', cookie: 'session_token=dummy' }),
    payload: { ...CSRF_PAYLOAD, config: { csrf: ['localhost:3000'] } },
  } as never)
  expect(result.user).toBeNull()
  expect(calls.count).toBe(0)
})
