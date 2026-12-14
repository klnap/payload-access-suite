import { expect, test } from 'bun:test'
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { buildDatabaseHooks } from './hooks'
import { sessionDtoPlugin } from './session-dto-plugin'
import { createBetterAuthStrategy } from './strategy'

function getSessionAfterHook(sessionGeneration: string) {
  const findCalls: unknown[] = []
  const payload = {
    config: { admin: { user: 'users' } },
    find: async (args: unknown) => {
      findCalls.push(args)
      return {
        docs: [
          {
            id: 'user-1',
            email: 'person@example.test',
            firstName: 'Test',
            lastName: 'Person',
            isActive: true,
            provisioningStatus: 'none',
            pasSessionGeneration: 'current-generation',
          },
        ],
      }
    },
    findByID: async () => ({
      userId: 'user-1',
      pasSessionGeneration: sessionGeneration,
    }),
  }
  const plugin = sessionDtoPlugin({ getPayload: async () => payload } as never)
  return { handler: plugin.hooks?.after?.[0]?.handler, findCalls }
}

test('get-session rejects a persisted session from an earlier security generation', async () => {
  const { handler } = getSessionAfterHook('previous-generation')
  expect(handler).toBeDefined()
  const response = await handler!({
    path: '/get-session',
    json: (body: unknown) => new Response(JSON.stringify(body)),
    context: {
      returned: {
        session: { id: 'session-1', userId: 'user-1' },
        user: { id: 'user-1', email: 'person@example.test' },
      },
    },
  } as never)

  expect(response).toBeNull()
})

test('get-session keeps a current persisted session available', async () => {
  const { handler, findCalls } = getSessionAfterHook('current-generation')
  expect(handler).toBeDefined()
  const context = {
    returned: {
      session: { id: 'session-1', userId: 'user-1' },
      user: { id: 'user-1', email: 'old@example.test' },
    },
  }
  const response = await handler!({
    path: '/get-session',
    json: (body: unknown) => new Response(JSON.stringify(body)),
    context,
  } as never)

  expect(response).toBeUndefined()
  expect(findCalls[0]).toMatchObject({ limit: 1, pagination: false, depth: 0 })
  expect(context.returned.user).toEqual({
    id: 'user-1',
    email: 'person@example.test',
    name: 'Test Person',
  })
})

test('Better Auth HTTP get-session returns null when a persisted session generation is stale', async () => {
  const generation = { current: 'generation-1' }
  const payloadState: {
    user: {
      id: string
      email: string
      firstName: string
      lastName: string
      isActive: boolean
      provisioningStatus?: string
    }
    missingUser: boolean
    failSessionRead: boolean
  } = {
    user: {
      id: 'user-1',
      email: 'person@example.test',
      firstName: 'Test',
      lastName: 'Person',
      isActive: true,
      provisioningStatus: 'none',
    },
    missingUser: false,
    failSessionRead: false,
  }
  const database = {
    user: [
      {
        id: 'user-1',
        firstName: 'Test',
        lastName: 'Person',
        email: 'person@example.test',
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    account: [] as Array<Record<string, unknown>>,
    session: [] as Array<Record<string, unknown>>,
    verification: [],
  }
  const payload = {
    config: { admin: { user: 'users' } },
    find: async () => ({
      docs: payloadState.missingUser
        ? []
        : [{ ...payloadState.user, pasSessionGeneration: generation.current }],
    }),
    findByID: async ({ id }: { id: string }) => {
      if (payloadState.failSessionRead) throw new Error('synthetic store failure')
      const session = database.session.find((row) => row.id === id)
      return session
        ? {
            userId: session.userId,
            pasSessionGeneration: session.pasSessionGeneration,
          }
        : null
    },
  }
  const host = { getPayload: async () => payload } as never
  const auth = betterAuth({
    baseURL: 'http://localhost:3000',
    basePath: '/api/access-suite/auth',
    secret: 'better-auth-http-get-session-test-secret-32-chars',
    database: memoryAdapter(database),
    user: {},
    session: {
      cookieCache: { enabled: false },
      additionalFields: {
        pasSessionGeneration: { type: 'string', required: false, input: false },
      },
    },
    emailAndPassword: { enabled: true, disableSignUp: true },
    databaseHooks: buildDatabaseHooks({ host }),
    plugins: [sessionDtoPlugin(host)],
  })
  const context = await auth.$context
  database.account.push({
    id: 'account-1',
    accountId: 'user-1',
    providerId: 'credential',
    userId: 'user-1',
    password: await context.password.hash('Test-password-123!'),
    createdAt: new Date(),
    updatedAt: new Date(),
  })

  const signIn = await auth.handler(
    new Request('http://localhost:3000/api/access-suite/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ email: 'person@example.test', password: 'Test-password-123!' }),
    })
  )
  expect(signIn.status).toBe(200)
  const cookies = signIn.headers.getSetCookie().map((cookie) => cookie.split(';')[0])
  expect(cookies.some((cookie) => cookie.split('=')[0]?.endsWith('session_token'))).toBe(true)
  const cookie = cookies.join('; ')

  const current = await auth.handler(
    new Request('http://localhost:3000/api/access-suite/auth/get-session', {
      headers: { cookie, origin: 'http://localhost:3000' },
    })
  )
  expect(current.status).toBe(200)
  expect((await current.json()).user).toMatchObject({ id: 'user-1' })

  generation.current = 'generation-2'
  const stale = await auth.handler(
    new Request('http://localhost:3000/api/access-suite/auth/get-session', {
      headers: { cookie, origin: 'http://localhost:3000' },
    })
  )
  expect(stale.status).toBe(200)
  expect(await stale.json()).toBeNull()

  const programmatic = await auth.api.getSession({ headers: new Headers({ cookie }) })
  expect(programmatic).toBeNull()
  const strategy = createBetterAuthStrategy({ getAuth: () => auth as never })
  const protectedRequest = await strategy.authenticate({
    payload: payload as never,
    headers: new Headers({ cookie }),
  } as never)
  expect(protectedRequest.user).toBeNull()

  const freshSignIn = await auth.handler(
    new Request('http://localhost:3000/api/access-suite/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ email: 'person@example.test', password: 'Test-password-123!' }),
    })
  )
  expect(freshSignIn.status).toBe(200)
  const freshCookie = freshSignIn.headers
    .getSetCookie()
    .map((item) => item.split(';')[0])
    .join('; ')
  const freshSession = await auth.handler(
    new Request('http://localhost:3000/api/access-suite/auth/get-session', {
      headers: { cookie: freshCookie, origin: 'http://localhost:3000' },
    })
  )
  expect((await freshSession.json()).user).toMatchObject({ id: 'user-1' })
  expect(
    await auth.api.getSession({ headers: new Headers({ cookie: freshCookie }) })
  ).toMatchObject({ user: { id: 'user-1' } })

  const persistedFreshSession = database.session.at(-1)
  expect(persistedFreshSession).toBeDefined()
  persistedFreshSession!.userId = 'user-mismatch'
  const mismatchedIdentity = await auth.handler(
    new Request('http://localhost:3000/api/access-suite/auth/get-session', {
      headers: { cookie: freshCookie, origin: 'http://localhost:3000' },
    })
  )
  expect(await mismatchedIdentity.json()).toBeNull()
  expect(await auth.api.getSession({ headers: new Headers({ cookie: freshCookie }) })).toBeNull()
  persistedFreshSession!.userId = 'user-1'

  payloadState.user.isActive = false
  expect(
    await (
      await auth.handler(
        new Request('http://localhost:3000/api/access-suite/auth/get-session', {
          headers: { cookie: freshCookie, origin: 'http://localhost:3000' },
        })
      )
    ).json()
  ).toBeNull()
  payloadState.user.isActive = true

  payloadState.user.provisioningStatus = 'pending'
  expect(
    await (
      await auth.handler(
        new Request('http://localhost:3000/api/access-suite/auth/get-session', {
          headers: { cookie: freshCookie, origin: 'http://localhost:3000' },
        })
      )
    ).json()
  ).toBeNull()
  payloadState.user.provisioningStatus = 'none'

  delete payloadState.user.provisioningStatus
  expect(
    await (
      await auth.handler(
        new Request('http://localhost:3000/api/access-suite/auth/get-session', {
          headers: { cookie: freshCookie, origin: 'http://localhost:3000' },
        })
      )
    ).json()
  ).toBeNull()
  const unprovisionedSignIn = await auth.handler(
    new Request('http://localhost:3000/api/access-suite/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ email: 'person@example.test', password: 'Test-password-123!' }),
    })
  )
  expect(unprovisionedSignIn.status).not.toBe(200)
  expect(
    unprovisionedSignIn.headers.getSetCookie().some((item) => item.includes('session_token'))
  ).toBe(false)
  payloadState.user.provisioningStatus = 'none'

  payloadState.missingUser = true
  expect(
    await (
      await auth.handler(
        new Request('http://localhost:3000/api/access-suite/auth/get-session', {
          headers: { cookie: freshCookie, origin: 'http://localhost:3000' },
        })
      )
    ).json()
  ).toBeNull()
  payloadState.missingUser = false

  payloadState.failSessionRead = true
  expect(
    await (
      await auth.handler(
        new Request('http://localhost:3000/api/access-suite/auth/get-session', {
          headers: { cookie: freshCookie, origin: 'http://localhost:3000' },
        })
      )
    ).json()
  ).toBeNull()
  payloadState.failSessionRead = false

  database.session.length = 0
  expect(
    await (
      await auth.handler(
        new Request('http://localhost:3000/api/access-suite/auth/get-session', {
          headers: { cookie: freshCookie, origin: 'http://localhost:3000' },
        })
      )
    ).json()
  ).toBeNull()
})
