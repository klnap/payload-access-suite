import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { accessSuite, getAccessSuite } from '@klnap/payload-access-suite'
import { buildConfig, getPayload, handleEndpoints, type Payload } from 'payload'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import {
  getAccessSuiteHandler,
  getRegisteredAuth,
} from '../../../payload/context/access-suite-surface'
import { deriveSecret } from '../../../plugin/config/resolve-auth-config'

const ORIGIN = 'http://rbac-int.test'
const AUTH = `${ORIGIN}/api/access-suite/auth`

function sessionCookie(response: Response): string {
  const cookie = response.headers
    .getSetCookie()
    .find((header) => header.startsWith('session_token='))
  if (!cookie) throw new Error('Better Auth session cookie was not set')
  return cookie.split(';', 1)[0]!
}

describe.skipIf(!intDatabaseConfigured)('Payload instance isolation (postgres)', () => {
  let first: RbacIntHandle
  let second: RbacIntHandle

  beforeAll(async () => {
    const explicit = 'first-instance-test-secret-32-characters'
    first = await createRbacIntPayload({
      apiTokens: true,
      accessSuitePlugin: (config) =>
        accessSuite({ secret: explicit })({ ...config, secret: '0123456789abcdef01234567' }),
    })
    expect((await getRegisteredAuth(first.payload).$context).secret).toBe(explicit)
    second = await createRbacIntPayload({
      apiTokens: true,
      secret: 'second-instance-test-secret-32-characters',
    })
  })

  afterAll(async () => {
    await Promise.all([first?.destroy(), second?.destroy()])
  })

  it('waits for config onInit and returns one ready API for concurrent callers', async () => {
    let calls = 0
    let callbackPayload: Payload | undefined
    const entered = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const config = {
      ...first.config,
      onInit: async (payload: Payload) => {
        await first.config.onInit?.(payload)
        calls += 1
        callbackPayload = payload
        expect(getAccessSuite(payload)).toBe(getAccessSuite(payload))
        entered.resolve()
        await release.promise
      },
    }
    const key = `${first.cacheKey}-concurrent-readiness`
    const pending = getPayload({
      config,
      key,
      onInit: (payload) => {
        expect(() => getAccessSuite(payload)).toThrow(
          'Access Suite is not initialized for this Payload instance'
        )
      },
    })
    const parallel = getPayload({ config, key })
    let resolved = false
    const initialized = Promise.all([pending, parallel]).then((instances) => {
      resolved = true
      return instances
    })
    try {
      await Promise.race([entered.promise, initialized])
      expect(callbackPayload).toBeDefined()
      expect(resolved).toBe(false)
    } finally {
      release.resolve()
    }
    const [instance, same] = await initialized
    try {
      expect(instance).toBe(same)
      expect(instance).toBe(callbackPayload)
      expect(calls).toBe(1)
      expect(getAccessSuite(instance)).toBe(getAccessSuite(same))
      expect(getAccessSuite(instance)).not.toBe(getAccessSuite(first.payload))
      expect(getAccessSuite(instance)).not.toBe(getAccessSuite(second.payload))
      expect(Object.hasOwn(instance, 'accessSuite')).toBe(false)
    } finally {
      await instance.destroy()
    }
  })

  it('removes the API after config onInit fails and permits a fresh native retry', async () => {
    let failedPayload: Payload | undefined
    const failure = new Error('test host initialization failure')
    const key = `${first.cacheKey}-failed-readiness`
    try {
      await expect(
        createRbacIntPayload({
          apiTokens: true,
          accessSuitePlugin: (config) =>
            accessSuite()({
              ...config,
              onInit: (payload) => {
                failedPayload = payload
                expect(getAccessSuite(payload)).toBeDefined()
                throw failure
              },
            }),
        })
      ).rejects.toThrow(failure.message)
      expect(failedPayload).toBeDefined()
      expect(() => getAccessSuite(failedPayload!)).toThrow(
        'Access Suite is not initialized for this Payload instance'
      )
      const retry = await getPayload({ config: first.config, key })
      try {
        expect(retry).not.toBe(failedPayload)
        expect(getAccessSuite(retry)).toBeDefined()
      } finally {
        await retry.destroy()
      }
    } finally {
      await failedPayload?.destroy()
    }
  })

  it('rejects native Payload with onInit disabled or Access Suite absent', async () => {
    const disabled = await getPayload({
      config: first.config,
      key: `${first.cacheKey}-disabled-init`,
      disableOnInit: true,
      disableDBConnect: true,
    })
    const plainConfig = buildConfig({
      db: first.config.db,
      secret: 'ordinary-payload-test-secret-0123456789',
    })
    const plain = await getPayload({
      config: plainConfig,
      key: `${first.cacheKey}-without-accessSuite`,
      disableDBConnect: true,
    })
    try {
      expect(() => getAccessSuite(disabled)).toThrow(
        'Access Suite is not initialized for this Payload instance'
      )
      expect(() => getAccessSuite(plain)).toThrow(
        'Access Suite is not initialized for this Payload instance'
      )
      expect(getAccessSuite(first.payload)).not.toBe(getAccessSuite(second.payload))
    } finally {
      await Promise.all([plain.destroy(), disabled.destroy()])
    }
  })

  it('keeps auth handlers and sessions bound to their own Payload instance', async () => {
    const role = await first.payload.create({
      collection: 'roles',
      data: { name: 'Instance A', permissions: { collections: {}, globals: {}, register: {} } },
      overrideAccess: true,
    })
    const user = await getAccessSuite(first.payload).users.create({
      email: 'instance-a@example.test',
      firstName: 'Instance',
      lastName: 'A',
      roleIds: [String(role.id)],

      skipInvite: true,
    })
    if (!('id' in user)) throw new Error('Expected user creation')
    await getAccessSuite(first.payload).passwords.set({
      userId: user.id,
      password: 'Aa1!aaaaaaaaaa',
    })

    const login = await getAccessSuiteHandler(first.payload)(
      new Request(`${AUTH}/sign-in/email`, {
        method: 'POST',
        headers: { origin: ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ email: user.email, password: 'Aa1!aaaaaaaaaa' }),
      })
    )
    expect(login.status).toBe(200)
    const cookie = sessionCookie(login)

    const [validSession, foreignSession] = await Promise.all([
      getAccessSuiteHandler(first.payload)(
        new Request(`${AUTH}/get-session`, { headers: { origin: ORIGIN, cookie } })
      ),
      getAccessSuiteHandler(second.payload)(
        new Request(`${AUTH}/get-session`, { headers: { origin: ORIGIN, cookie } })
      ),
    ])
    expect(await validSession.json()).toMatchObject({ user: { email: user.email } })
    expect(await foreignSession.json()).toBeNull()
  })

  const signInAndCheck = async (handle: RbacIntHandle, email: string) => {
    const role = await handle.payload.create({
      collection: 'roles',
      data: {
        name: `Instance ${email}`,
        permissions: { collections: {}, globals: {}, register: {} },
      },
      overrideAccess: true,
    })
    const user = await getAccessSuite(handle.payload).users.create({
      email,
      firstName: 'Instance',
      lastName: 'Tester',
      roleIds: [String(role.id)],

      skipInvite: true,
    })
    if (!('id' in user)) throw new Error('Expected user creation')
    await getAccessSuite(handle.payload).passwords.set({
      userId: user.id,
      password: 'Aa1!aaaaaaaaaa',
    })

    const login = await getAccessSuiteHandler(handle.payload)(
      new Request(`${AUTH}/sign-in/email`, {
        method: 'POST',
        headers: { origin: ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ email, password: 'Aa1!aaaaaaaaaa' }),
      })
    )
    expect(login.status).toBe(200)
    const cookie = sessionCookie(login)
    const endpointSession = await handleEndpoints({
      config: handle.config,
      payloadInstanceCacheKey: handle.cacheKey,
      request: new Request(`${ORIGIN}/api/access-suite/auth/get-session`, {
        headers: { origin: ORIGIN, cookie },
      }),
    })
    expect(await endpointSession.json()).toMatchObject({ user: { email } })

    const ownAuth = await handle.payload.auth({ headers: new Headers({ cookie }) })
    expect(ownAuth.user).toMatchObject({ email })
    return cookie
  }

  const verifyReusedPluginFunctionBinding = async (reverseInitialization: boolean) => {
    const sharedPlugin = accessSuite()
    const sourceSecrets = {
      first: 'first-source-secret-for-reused-plugin',
      second: 'second-source-secret-for-reused-plugin',
    } as const
    const pair: Partial<Record<'first' | 'second', RbacIntHandle>> = {}
    try {
      const order = reverseInitialization
        ? (['second', 'first'] as const)
        : (['first', 'second'] as const)
      for (const instance of order) {
        pair[instance] = await createRbacIntPayload({
          apiTokens: true,
          accessSuitePlugin: (config) =>
            sharedPlugin({ ...config, secret: sourceSecrets[instance] }),
        })
        expect((await getRegisteredAuth(pair[instance].payload).$context).secret).toBe(
          deriveSecret(sourceSecrets[instance])
        )
      }
      const first = pair.first!
      const second = pair.second!
      const suffix = reverseInitialization ? 'reverse' : 'forward'
      await signInAndCheck(first, `same-plugin-${suffix}-a@example.test`)
      const secondCookie = await signInAndCheck(second, `same-plugin-${suffix}-b@example.test`)

      const foreignEndpoint = await handleEndpoints({
        config: first.config,
        payloadInstanceCacheKey: first.cacheKey,
        request: new Request(`${ORIGIN}/api/access-suite/auth/get-session`, {
          headers: { origin: ORIGIN, cookie: secondCookie },
        }),
      })
      expect(await foreignEndpoint.json()).toBeNull()
      const foreignAuth = await first.payload.auth({
        headers: new Headers({ cookie: secondCookie }),
      })
      expect(foreignAuth.user).toBeNull()
    } finally {
      await Promise.all([pair.first?.destroy(), pair.second?.destroy()])
    }
  }

  it('keeps a reused plugin function bound when Payload instances initialize forward', async () => {
    await verifyReusedPluginFunctionBinding(false)
  })

  it('keeps a reused plugin function bound when Payload instances initialize in reverse order', async () => {
    await verifyReusedPluginFunctionBinding(true)
  })
})
