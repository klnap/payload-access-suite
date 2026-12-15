import { describe, expect, test } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { initI18n } from '@payloadcms/translations'
import { en } from '@payloadcms/translations/languages/en'
import { pl } from '@payloadcms/translations/languages/pl'
import type { Config, Endpoint } from 'payload'
import { matrixCustomFromFields } from '../core/rbac/matrix-config'
import { accessSuiteTranslations, accessSuiteTranslationsFor } from '../shared/i18n/translations'
import { API_PATH } from '../shared/paths/api-paths'
import { deriveSecret } from './config/resolve-auth-config'
import type { AccessSuiteConfig } from './config/types'
import { accessSuite } from './runtime/create-runtime'

const TEST_SECRET = 's'.repeat(32)

const HOST_COLLECTIONS = [
  { slug: 'users', fields: [{ name: 'email', type: 'email' as const }] },
  { slug: 'posts', fields: [{ name: 'title', type: 'text' as const }] },
] satisfies Config['collections']

function composeWithAccessSuite(
  options: Partial<AccessSuiteConfig> = {},
  views?: Record<string, unknown>,
  adminOverrides?: Partial<Config['admin']>
): Config {
  const plugin = accessSuite({ secret: TEST_SECRET, ...options })
  const incoming = {
    collections: [...HOST_COLLECTIONS],
    admin: { user: 'users', components: { views }, ...adminOverrides },
  } as Config
  const result = plugin(incoming)
  if (result instanceof Promise) {
    throw new Error('payload plugin composition test expected synchronous plugin')
  }
  return result
}

function collectComponentPaths(value: unknown, out: Set<string>): void {
  if (typeof value === 'string' && value.startsWith('@klnap/payload-access-suite/')) {
    out.add(value)
  } else if (Array.isArray(value)) {
    for (const item of value) collectComponentPaths(item, out)
  } else if (value && typeof value === 'object') {
    for (const v of Object.values(value)) collectComponentPaths(v, out)
  }
}

function accessSuitePluginEndpoints(config: Config): Array<{ method: string; path: string }> {
  return (config.endpoints ?? [])
    .filter((e): e is Endpoint => typeof e.path === 'string' && typeof e.method === 'string')
    .filter((e) => e.path.startsWith('/access-suite/'))
    .map((e) => ({ method: e.method.toLowerCase(), path: e.path }))
    .sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method))
}

const DEFAULT_ACCESS_SUITE_ENDPOINTS = [
  { method: 'get', path: '/access-suite/auth/:path*' },
  { method: 'post', path: '/access-suite/auth/:path*' },
  { method: 'post', path: API_PATH.account.changePassword },
  { method: 'post', path: API_PATH.account.link.password },
  { method: 'post', path: API_PATH.account.link.passwordReset },
  { method: 'post', path: API_PATH.invitations.invite },
  { method: 'post', path: API_PATH.invitations.validate },
  { method: 'post', path: API_PATH.invitations.resend },
  { method: 'post', path: API_PATH.invitations.revoke },
  { method: 'get', path: API_PATH.sessions.list },
  { method: 'post', path: API_PATH.sessions.revoke },
  { method: 'post', path: API_PATH.users.requestPasswordEmail },
  { method: 'post', path: API_PATH.users.sendPasswordReset },
  { method: 'get', path: API_PATH.users.sessions },
]

const DEFAULT_OWNED_COLLECTION_SLUGS = ['invitations', 'roles']

const DEFAULT_COMPONENT_PATHS = [
  '@klnap/payload-access-suite/client#AdminSessionGuard',
  '@klnap/payload-access-suite/client#AdminStyles',
  '@klnap/payload-access-suite/client#ApiTokenCreateAction',
  '@klnap/payload-access-suite/client#ApiTokenPermissionsField',
  '@klnap/payload-access-suite/client#ApiTokenSaveButton',
  '@klnap/payload-access-suite/client#HeaderAccountHide',
  '@klnap/payload-access-suite/client#InvitationExpiresAtField',
  '@klnap/payload-access-suite/client#InvitationRenewField',
  '@klnap/payload-access-suite/client#InvitationRolesField',
  '@klnap/payload-access-suite/client#PermissionsCollections',
  '@klnap/payload-access-suite/client#RoleUsersDrawerListView',
  '@klnap/payload-access-suite/client#RoleUsersList',
  '@klnap/payload-access-suite/client#SendResetPasswordField',
  '@klnap/payload-access-suite/client#UserIdentityField',
  '@klnap/payload-access-suite/client#UserRolesSaveButton',
  '@klnap/payload-access-suite/client#UserSessionsField',
  '@klnap/payload-access-suite/rsc#AccessHub',
  '@klnap/payload-access-suite/rsc#AccessListTabs',
  '@klnap/payload-access-suite/rsc#Account',
  '@klnap/payload-access-suite/rsc#ForgotPassword',
  '@klnap/payload-access-suite/rsc#InviteAccept',
  '@klnap/payload-access-suite/rsc#Login',
  '@klnap/payload-access-suite/rsc#Logout',
  '@klnap/payload-access-suite/rsc#LogoutInactivity',
  '@klnap/payload-access-suite/rsc#ResetPassword',
  '@klnap/payload-access-suite/rsc#RoleUsersCell',
  '@klnap/payload-access-suite/rsc#RolesListCell',
  '@klnap/payload-access-suite/rsc#Sessions',
  '@klnap/payload-access-suite/rsc#SetPassword',
  '@klnap/payload-access-suite/rsc#UserAvatarCell',
  '@klnap/payload-access-suite/rsc#UserFooterRsc',
]

describe('payload plugin composition (accessSuite() without modules key)', () => {
  test('uses the original Payload secret when Access Suite options omit it', () => {
    const config = { secret: TEST_SECRET, collections: HOST_COLLECTIONS } as Config
    for (const plugin of [accessSuite(), accessSuite({}), accessSuite({ invitations: false })]) {
      expect(plugin(config)).toHaveProperty('secret', TEST_SECRET)
    }

    const sourceError = /automatic secret derivation requires a non-blank Payload config.secret/
    for (const secret of [undefined, '', ' '.repeat(64), '0123456789abcdef01234567']) {
      expect(() => accessSuite()({ ...config, secret } as Config)).toThrow(sourceError)
    }
    const shortSource = '0123456789abcdef01234567'
    expect(accessSuite({ secret: TEST_SECRET })({ ...config, secret: shortSource })).toHaveProperty(
      'secret',
      shortSource
    )
    for (const secret of [undefined, '', ' '.repeat(64), null, 32, 'short']) {
      expect(() => accessSuite({ secret } as AccessSuiteConfig)).toThrow(
        /secret must be at least 32/
      )
    }
  })

  test('derives a stable, domain-separated key from unmodified source bytes', () => {
    const minimum = '0123456789abcdef0123456789abcdef'
    const key = deriveSecret(minimum)
    expect(key).toBe('O0k69DHx4Qg_5RHtDGLrPNIYwwO7BQIJuVs7tY0ln6Q')
    expect(deriveSecret(minimum)).toBe(key)
    expect(deriveSecret(` ${minimum} `)).not.toBe(key)
    for (const encoding of ['hex', 'base64'] as const) {
      const source = randomBytes(32).toString(encoding)
      const derived = deriveSecret(source)
      expect(derived).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(Buffer.from(derived, 'base64url')).toHaveLength(32)
      expect(derived).not.toBe(source)
      expect(derived).not.toBe(key)
    }
  })

  test('pins the native toast position and preserves the other host settings', () => {
    const toast = { duration: 5000, limit: 3, expand: true, position: 'top-left' } as const
    const { admin } = composeWithAccessSuite(undefined, undefined, { toast })
    expect(admin?.toast).toEqual({ ...toast, position: 'bottom-right' })
    expect(toast.position).toBe('top-left')
  })

  test('loads styles through the Admin layout and preserves host provider and navigation order', () => {
    const hostProviders = ['host#First', 'host#Second']
    const admin = composeWithAccessSuite(undefined, undefined, {
      components: { providers: hostProviders, afterNav: ['host#Navigation'] },
    }).admin
    const styles = '@klnap/payload-access-suite/client#AdminStyles'
    expect(admin?.components?.providers).toEqual([...hostProviders, styles])
    expect(admin?.components?.afterNav).not.toContain(styles)
    expect(admin?.components?.afterNav).toContain('host#Navigation')
    expect(hostProviders).toEqual(['host#First', 'host#Second'])
  })

  test('registers custom footer actions in Payload dependencies without replacing host entries', () => {
    const config = composeWithAccessSuite(
      {
        admin: {
          footer: {
            items: [
              {
                id: 'support',
                type: 'action',
                label: 'Support',
                Component: './components/Support#SupportAction',
              },
            ],
          },
        },
      },
      undefined,
      {
        dependencies: {
          host: { type: 'component', path: './components/Host' },
          'payload-access-suite.footer.support': {
            type: 'component',
            path: './components/Support#SupportAction',
            clientProps: { hostOption: true },
          },
        },
      }
    )
    expect(config.admin?.dependencies).toEqual({
      host: { type: 'component', path: './components/Host' },
      'payload-access-suite.footer.support': {
        type: 'component',
        path: './components/Support#SupportAction',
        clientProps: { hostOption: true },
      },
    })
  })

  test('adds owned collections roles and invitations', () => {
    const config = composeWithAccessSuite()
    const slugs = (config.collections ?? []).map((c) => c.slug).sort()
    for (const slug of DEFAULT_OWNED_COLLECTION_SLUGS) {
      expect(slugs).toContain(slug)
    }
    expect(slugs).toContain('users')
    expect(slugs).toContain('posts')
  })

  test('registers ownerless API tokens and authenticates before the human strategy', () => {
    const plugin = accessSuite({
      secret: TEST_SECRET,
      apiTokens: true,
    })
    const result = plugin({
      collections: [
        { slug: 'staff', fields: [{ name: 'email', type: 'email' }] },
        { slug: 'posts', fields: [{ name: 'title', type: 'text' }] },
      ],
      admin: { user: 'staff' },
    } as Config)
    if (result instanceof Promise) throw new Error('expected sync plugin')
    const token = result.collections?.find((collection) => collection.slug === 'api-tokens')
    const fieldNames = token?.fields?.flatMap((field) =>
      'name' in field && field.name ? [field.name] : []
    )
    expect(fieldNames).not.toContain('super-admin')
    expect(fieldNames).not.toContain('roles')
    expect(token?.admin?.group).toBe('Access')
    expect(
      result.collections
        ?.find((collection) => collection.slug === 'staff')
        ?.auth?.strategies?.map((s) => s.name)
    ).toEqual(['access-suite-api-token', 'better-auth'])
  })

  test('access collections use Payload native navigation grouping', () => {
    const config = composeWithAccessSuite()
    for (const slug of ['users', 'roles', 'invitations'] as const) {
      expect(config.collections?.find((c) => c.slug === slug)?.admin?.group).toBe('Access')
    }
  })

  test('merges Access Suite translations into Payload i18n (host overrides)', () => {
    const hostTranslations = { en: { custom: { key: 'value' } } }
    const incoming = {
      collections: [...HOST_COLLECTIONS],
      admin: { user: 'users' },
      i18n: { translations: hostTranslations },
    } as Config
    const result = accessSuite({
      secret: TEST_SECRET,
      auth: { emailAndPassword: {} },
    })(incoming)
    if (result instanceof Promise) {
      throw new Error('expected sync plugin')
    }
    expect(result.i18n?.translations).not.toBe(hostTranslations)
    expect(result.i18n?.translations?.en?.custom?.key).toBe('value')
    expect(result.i18n?.translations?.en?.accessSuite).toBeDefined()
  })

  test('ships English defaults and lets native Payload translations override or extend locales', async () => {
    expect(Object.keys(accessSuiteTranslations)).toEqual(['en'])
    expect(accessSuiteTranslationsFor('pl')).toEqual(accessSuiteTranslations.en)
    const hostTranslations = {
      en: { accessSuite: { views: { login: { forgotPassword: 'Host translation' } } } },
      pl: { accessSuite: { views: { login: { forgotPassword: 'Polish host translation' } } } },
    }
    const incoming = {
      collections: [...HOST_COLLECTIONS],
      admin: { user: 'users' },
      i18n: {
        fallbackLanguage: 'en',
        supportedLanguages: { en, pl },
        translations: hostTranslations,
      },
    } as unknown as Config
    const result = accessSuite({ secret: TEST_SECRET })(incoming)
    if (result instanceof Promise) throw new Error('expected sync plugin')
    const english = result.i18n?.translations?.en as typeof accessSuiteTranslations.en | undefined
    expect(english?.accessSuite.views.login.forgotPassword).toBe('Host translation')
    const polish = result.i18n?.translations?.pl as typeof accessSuiteTranslations.en | undefined
    expect(polish?.accessSuite.views.login.forgotPassword).toBe('Polish host translation')
    expect(polish?.accessSuite.rbac.apiTokenCreateDescription).toBe(
      accessSuiteTranslations.en.accessSuite.rbac.apiTokenCreateDescription
    )
    expect(hostTranslations.en.accessSuite.views).toEqual({
      login: { forgotPassword: 'Host translation' },
    })
    const translator = await initI18n({
      config: result.i18n as Parameters<typeof initI18n>[0]['config'],
      context: 'api',
      language: 'en',
    })
    expect(translator.t('accessSuite:views:login:forgotPassword' as never)).toBe('Host translation')
    expect(translator.t('accessSuite:views:otp:title' as never)).toBe(
      accessSuiteTranslations.en.accessSuite.views.otp.title
    )
    const polishTranslator = await initI18n({
      config: result.i18n as Parameters<typeof initI18n>[0]['config'],
      context: 'api',
      language: 'pl',
    })
    expect(polishTranslator.t('accessSuite:views:login:forgotPassword' as never)).toBe(
      'Polish host translation'
    )
  })

  test('leaves email unset when the host omits config.email', () => {
    const result = composeWithAccessSuite()
    expect(result.email).toBeUndefined()
  })

  test('keeps the /access compatibility view without injecting a custom sidebar link', () => {
    const config = composeWithAccessSuite()
    const views = config.admin?.components?.views as Record<string, { path?: string }>
    expect(views?.access?.path).toBe('/access')
    const links = config.admin?.components?.afterNavLinks ?? []
    expect(links).not.toContain('@klnap/payload-access-suite/client#AccessNavLink')
  })
  test('preserves a host-provided admin avatar', () => {
    const avatar = { Component: '/host/Avatar' }
    expect(composeWithAccessSuite({}, undefined, { avatar }).admin?.avatar).toBe(avatar)
  })
  test('admin.accessHub hides its view while keeping user security integration installed', () => {
    const config = composeWithAccessSuite({ admin: { accessHub: false } })
    expect(config.admin?.components?.views).not.toHaveProperty('access')
    const users = config.collections?.find((collection) => collection.slug === 'users')
    expect(users?.fields?.some((field) => field.name === 'roles')).toBe(true)
    expect(users?.hooks?.beforeChange?.length).toBeGreaterThan(0)
  })
  test('does not expose an HTTP bootstrap endpoint or admin view', () => {
    const config = composeWithAccessSuite()
    expect(accessSuitePluginEndpoints(config).map((endpoint) => endpoint.path)).not.toContain(
      '/access-suite/bootstrap/root'
    )
    expect(config.admin?.components?.views).not.toHaveProperty('accessSuiteBootstrap')
  })
  test('allows a host custom view at the former bootstrap route', () => {
    const config = composeWithAccessSuite(
      {},
      {
        hostBootstrap: { Component: '/host/bootstrap', path: '/bootstrap', exact: true },
      }
    )
    expect(config.admin?.components?.views).toHaveProperty('hostBootstrap')
  })
  test('rejects host collections that collide with Access Suite-owned collection slugs', () => {
    const plugin = accessSuite({
      secret: TEST_SECRET,
      auth: { emailAndPassword: {} },
    })
    expect(() =>
      plugin({
        collections: [...HOST_COLLECTIONS, { slug: 'roles', fields: [] }],
      } as Config)
    ).toThrow('collection slug "roles" is reserved')
  })
  test('reserves the collection slug needed by the Better Auth REST endpoint', () => {
    const plugin = accessSuite({
      secret: TEST_SECRET,
      auth: { emailAndPassword: {} },
    })
    expect(() =>
      plugin({
        collections: [...HOST_COLLECTIONS, { slug: 'access-suite', fields: [] }],
      } as Config)
    ).toThrow('collection slug "access-suite" is reserved by the Better Auth API route')
  })
  describe('Auth Store table ownership', () => {
    const compose = (collections: unknown[], globals: unknown[] = []) =>
      accessSuite({ secret: TEST_SECRET, auth: { emailAndPassword: { otp: true } } })({
        collections: [...HOST_COLLECTIONS, ...collections],
        globals,
        admin: { user: 'users' },
      } as Config)

    test.each([
      ['a pas-* slug', { slug: 'pas-sessions', fields: [] }],
      ['a slug that snake-cases to an Auth Store table', { slug: 'pas_accounts', fields: [] }],
      ['a camelCase slug', { slug: 'pasVerifications', fields: [] }],
      ['a dbName override', { slug: 'sign-ins', dbName: 'pas_rate_limits', fields: [] }],
      ['the two-factor table', { slug: 'pas-two-factors', fields: [] }],
      [
        'a generated array-field table',
        { slug: 'pas', fields: [{ name: 'accounts', type: 'array', fields: [] }] },
      ],
    ])('rejects %s before any schema work', (_label, collection) => {
      expect(() => compose([collection])).toThrow(/pas[-_]|owned by Access Suite|reserved/)
    })

    test('rejects a global that occupies an Auth Store table', () => {
      expect(() => compose([], [{ slug: 'pas-sessions', fields: [] }])).toThrow(
        /owned by Access Suite|reserved/
      )
    })

    test('rejects a host collection whose table matches an owned application collection', () => {
      expect(() => compose([{ slug: 'apiTokens', fields: [] }])).toThrow('owned by Access Suite')
    })

    test('accepts ordinary collections that merely resemble Auth Store names', () => {
      expect(() =>
        compose([
          { slug: 'accounts', fields: [] },
          { slug: 'sessions', fields: [] },
          { slug: 'verifications', fields: [] },
          { slug: 'rate-limits', fields: [] },
          { slug: 'pas-accounts-archive', fields: [] },
          { slug: 'pasta', fields: [{ name: 'sessions', type: 'array', fields: [] }] },
        ])
      ).not.toThrow()
    })
  })

  test('fails clearly when the Access Suite plugin is applied twice', () => {
    const plugin = accessSuite({
      secret: TEST_SECRET,
      auth: { emailAndPassword: {} },
    })
    const once = plugin({
      collections: [...HOST_COLLECTIONS],
    } as Config)
    if (once instanceof Promise) throw new Error('expected sync plugin')
    expect(() => plugin(once)).toThrow('duplicate accessSuite() installation')
  })

  test('reserves the Better Auth route namespace', () => {
    const plugin = accessSuite({
      secret: TEST_SECRET,
      auth: { emailAndPassword: {} },
    })
    expect(() =>
      plugin({
        collections: [...HOST_COLLECTIONS],
        endpoints: [
          {
            path: '/access-suite/auth/:all*',
            method: 'get',
            handler: async () => Response.json({ host: true }),
          },
        ],
      } as Config)
    ).toThrow('conflicts with reserved Better Auth route /access-suite/auth/*')
  })
  test('rejects host values in Access Suite-reserved custom namespace', () => {
    const plugin = accessSuite({
      secret: TEST_SECRET,
      auth: { emailAndPassword: {} },
    })
    expect(() =>
      plugin({
        collections: [...HOST_COLLECTIONS],
        custom: { accessSuite: { hostValue: true } },
      } as Config)
    ).toThrow('config.custom.accessSuite is reserved')
  })
  test('rejects a custom API route that would break Access Suite auth endpoints', () => {
    const plugin = accessSuite({
      secret: TEST_SECRET,
      auth: { emailAndPassword: {} },
    })
    expect(() =>
      plugin({ collections: [...HOST_COLLECTIONS], routes: { api: '/v1' } } as Config)
    ).toThrow(
      'payload-access-suite: routes.api "/v1" is unsupported; Access Suite authentication is mounted under "/api/access-suite/auth"'
    )
  })
  test('rejects host views that collide with Access Suite account routes', () => {
    expect(() =>
      composeWithAccessSuite(
        {},
        {
          hostAccess: { Component: '/host/access', path: '/access', exact: true },
        }
      )
    ).toThrow('Admin view path "/access" conflicts with a reserved Access Suite route')
  })
  test('rejects cascading host views that shadow nested Access Suite routes', () => {
    expect(() =>
      composeWithAccessSuite(
        {},
        {
          hostAccount: { Component: '/host/account', path: '/account' },
        }
      )
    ).toThrow('Admin view path "/account" conflicts with a reserved Access Suite route')
  })
  test('rejects host views that reuse an Access Suite-owned view key', () => {
    expect(() =>
      composeWithAccessSuite(
        {},
        {
          login: { Component: '/host/login' },
        }
      )
    ).toThrow('Admin view key "login" is reserved by Access Suite')
  })

  test('registers RBAC HTTP endpoints', () => {
    const keys = accessSuitePluginEndpoints(composeWithAccessSuite()).map(
      (e) => `${e.method} ${e.path}`
    )
    const expected = DEFAULT_ACCESS_SUITE_ENDPOINTS.map((e) => `${e.method} ${e.path}`)
    expect(new Set(keys)).toEqual(new Set(expected))
    expect(keys.length).toBe(expected.length)
  })

  test('registers login through Payload native Admin views', () => {
    const views = composeWithAccessSuite().admin?.components?.views
    expect(views?.login).toEqual({ Component: '@klnap/payload-access-suite/rsc#Login' })
  })

  test('wires Better Auth strategy on users collection', () => {
    const users = composeWithAccessSuite().collections?.find((c) => c.slug === 'users')
    expect(users?.auth).toMatchObject({
      disableLocalStrategy: true,
      useSessions: false,
      useAPIKey: false,
      verify: false,
    })
    const auth = users?.auth
    expect(auth && typeof auth === 'object' && 'strategies' in auth).toBe(true)
    const strategies = (auth as { strategies?: unknown[] }).strategies
    expect(Array.isArray(strategies)).toBe(true)
    // API tokens are enabled by default and authenticate before the human (Better Auth) strategy.
    expect(strategies?.length).toBe(2)
    expect(strategies?.[0]).toMatchObject({ name: 'access-suite-api-token' })
  })

  test('users edit uses native tabs with identity inside Account tab only', () => {
    const users = composeWithAccessSuite().collections?.find((c) => c.slug === 'users')
    const fields = users?.fields ?? []
    expect(fields.some((f) => 'name' in f && f.name === 'identity')).toBe(false)
    const tabs = fields.find(
      (f) => 'type' in f && f.type === 'tabs' && f.admin?.className === 'access-user-admin-tabs'
    )
    expect(tabs).toBeDefined()
    const account = tabs?.tabs?.[0]
    expect(typeof account?.label).toBe('function')
    expect(account?.fields?.some((f) => 'name' in f && f.name === 'identity')).toBe(true)
    expect(account?.fields?.some((f) => 'name' in f && f.name === 'roles')).toBe(false)
    expect(account?.fields?.some((f) => 'name' in f && f.name === 'isActive')).toBe(false)
    const roles = fields.find((f) => 'name' in f && f.name === 'roles')
    expect(roles?.admin?.position).toBe('sidebar')
    const tabsField = fields.find(
      (f) => 'type' in f && f.type === 'tabs' && f.admin?.className === 'access-user-admin-tabs'
    )
    const security = tabsField?.tabs?.[2]
    expect(typeof security?.label).toBe('function')
    expect(security?.fields?.some((f) => 'name' in f && f.name === 'authAccountInsightsUi')).toBe(
      false
    )
  })

  test('users collection has provisioning and role hooks', () => {
    const users = composeWithAccessSuite().collections?.find((c) => c.slug === 'users')
    const beforeChange = users?.hooks?.beforeChange
    const beforeDelete = users?.hooks?.beforeDelete
    expect(
      Array.isArray(beforeChange) ? beforeChange.length : beforeChange ? 1 : 0
    ).toBeGreaterThan(0)
    expect(
      Array.isArray(beforeDelete) ? beforeDelete.length : beforeDelete ? 1 : 0
    ).toBeGreaterThan(0)
  })

  test('admin component path strings match default snapshot', () => {
    const config = composeWithAccessSuite()
    const paths = new Set<string>()
    collectComponentPaths(config, paths)
    expect([...paths].sort()).toEqual(DEFAULT_COMPONENT_PATHS)
  })

  test('exposes login flags on custom.accessSuite', () => {
    const custom = composeWithAccessSuite().custom as { accessSuite?: { login?: unknown } }
    expect(custom.accessSuite?.login).toEqual({
      loginOtp: false,
    })
  })

  test('login OTP is exposed only when explicitly opted in', () => {
    const custom = composeWithAccessSuite({ auth: { emailAndPassword: { otp: true } } }).custom as {
      accessSuite?: { login?: { loginOtp?: boolean } }
    }
    expect(custom.accessSuite?.login?.loginOtp).toBe(true)
  })
})

describe('payload plugin composition (password recovery)', () => {
  test('always registers recovery views, endpoints, and user actions', () => {
    const config = composeWithAccessSuite()
    const views = config.admin?.components?.views as Record<string, unknown> | undefined
    expect(views?.forgot).toBeDefined()
    const paths = accessSuitePluginEndpoints(config).map((e) => e.path)
    expect(paths).toContain(API_PATH.users.sendPasswordReset)
    expect(paths).toContain(API_PATH.users.requestPasswordEmail)
    expect(paths).toContain(API_PATH.account.link.passwordReset)
    const routes = config.admin?.routes as Record<string, string> | undefined
    expect(routes?.forgot).toBe('/forgot')
    const componentPaths = new Set<string>()
    collectComponentPaths(config, componentPaths)
    expect(componentPaths.has('@klnap/payload-access-suite/rsc#ForgotPassword')).toBe(true)
    const users = config.collections?.find((c) => c.slug === 'users')
    expect(JSON.stringify(users?.fields)).toContain(
      '@klnap/payload-access-suite/client#SendResetPasswordField'
    )
  })
})

describe('payload plugin composition (invitations false)', () => {
  test('omits invitations collection and invite endpoints', () => {
    const config = composeWithAccessSuite({ invitations: false })
    const slugs = (config.collections ?? []).map((c) => c.slug)
    expect(slugs).not.toContain('invitations')
    expect(slugs).toContain('roles')
    expect(accessSuitePluginEndpoints(config)).toEqual([
      { method: 'post', path: API_PATH.account.changePassword },
      { method: 'post', path: API_PATH.account.link.password },
      { method: 'post', path: API_PATH.account.link.passwordReset },
      { method: 'get', path: '/access-suite/auth/:path*' },
      { method: 'post', path: '/access-suite/auth/:path*' },
      { method: 'get', path: API_PATH.sessions.list },
      { method: 'post', path: API_PATH.sessions.revoke },
      { method: 'post', path: API_PATH.users.requestPasswordEmail },
      { method: 'post', path: API_PATH.users.sendPasswordReset },
      { method: 'get', path: API_PATH.users.sessions },
    ])
  })

  test('no invitation collection field components when invitations disabled', () => {
    const config = composeWithAccessSuite({ invitations: false })
    const paths = new Set<string>()
    collectComponentPaths(config, paths)
    const clientInvitationFields = [...paths].filter((p) => p.includes('client#Invitation'))
    expect(clientInvitationFields).toEqual([])
  })

  test('does not register inviteAccept admin view', () => {
    const config = composeWithAccessSuite({ invitations: false })
    const views = config.admin?.components?.views as Record<string, unknown> | undefined
    expect(views?.inviteAccept).toBeUndefined()
    const paths = new Set<string>()
    collectComponentPaths(config, paths)
    expect(paths.has('@klnap/payload-access-suite/rsc#InviteAccept')).toBe(false)
  })

  test('roles and users retain native access components without invitations collection', () => {
    const config = composeWithAccessSuite({ invitations: false })
    const paths = new Set<string>()
    collectComponentPaths(config, paths)
    expect(paths.has('@klnap/payload-access-suite/client#RoleUsersDrawerListView')).toBe(true)
    expect(paths.has('@klnap/payload-access-suite/rsc#RolesListCell')).toBe(true)
    const roles = config.collections?.find((c) => c.slug === 'roles')
    expect(roles).toBeDefined()
    const users = config.collections?.find((c) => c.slug === 'users')
    expect(users?.admin?.components?.views?.list?.Component).toBe(
      '@klnap/payload-access-suite/client#RoleUsersDrawerListView'
    )
  })
})

describe('native resource composition', () => {
  test('keeps endpoint precedence and collection registration order', () => {
    const config = composeWithAccessSuite()
    expect(config.collections?.slice(0, 5).map(({ slug }) => slug)).toEqual([
      'users',
      'posts',
      'roles',
      'invitations',
      'api-tokens',
    ])
    expect(config.endpoints?.map(({ path }) => path)).toEqual([
      '/access-suite/auth/:path*',
      '/access-suite/auth/:path*',
      API_PATH.invitations.validate,
      API_PATH.invitations.invite,
      API_PATH.invitations.revoke,
      API_PATH.invitations.resend,
      API_PATH.users.requestPasswordEmail,
      API_PATH.users.sendPasswordReset,
      API_PATH.sessions.list,
      API_PATH.users.sessions,
      API_PATH.sessions.revoke,
      API_PATH.account.changePassword,
      API_PATH.account.link.password,
      API_PATH.account.link.passwordReset,
    ])
  })

  test('keeps disabled invitation acceptance path reserved and removes the machine strategy', () => {
    const options = { invitations: false, apiTokens: false } satisfies Partial<AccessSuiteConfig>
    const config = composeWithAccessSuite(options)
    expect(config.collections?.map(({ slug }) => slug)).not.toContain('api-tokens')
    expect(
      config.collections
        ?.find(({ slug }) => slug === 'users')
        ?.auth?.strategies?.map(({ name }) => name)
    ).toEqual(['better-auth'])
    expect(() =>
      composeWithAccessSuite(options, {
        shadow: { Component: '/host/Shadow', path: '/invite/accept' },
      })
    ).toThrow(/reserved Access Suite route/)
  })

  test('validates host endpoint and technical collection collisions before merging', () => {
    const storeSlug = composeWithAccessSuite().collections?.find(
      (collection) => collection.custom?.accessSuiteAuthStore
    )?.slug
    if (!storeSlug) throw new Error('expected Auth Store')
    const plugin = accessSuite({ secret: TEST_SECRET })
    expect(() =>
      plugin({
        collections: [...HOST_COLLECTIONS, { slug: storeSlug, fields: [] }],
      } as Config)
    ).toThrow(/reserved for the Auth Store/)
    expect(() =>
      plugin({
        collections: [...HOST_COLLECTIONS],
        endpoints: [
          {
            path: API_PATH.sessions.list,
            method: 'get',
            handler: () => new Response(),
          },
        ],
      } as Config)
    ).toThrow(/conflicts with a host endpoint/)
  })

  test('fresh resource definitions and matrix options belong to each host configuration', () => {
    const plugin = accessSuite({
      secret: TEST_SECRET,
      permissions: {
        matrix: {
          resources: { roles: { title: 'Role policy' } },
        },
      },
    })
    const configure = (slug: string, route: string) => {
      const result = plugin({
        collections: [
          { slug, fields: [] },
          { slug: 'posts', fields: [] },
        ],
        admin: { user: slug },
        routes: { admin: route },
      } as Config)
      if (result instanceof Promise) throw new Error('expected sync plugin')
      return result
    }
    const first = configure('staff', '/office')
    const second = configure('members', '/dashboard')
    const tokenMatrix = (config: Config) =>
      matrixCustomFromFields(config.collections?.find(({ slug }) => slug === 'api-tokens')?.fields)
    expect(tokenMatrix(first)?.rbacExcludedResources).toContain('staff')
    expect(tokenMatrix(first)?.rbacExcludedResources).not.toContain('members')
    expect(tokenMatrix(second)?.rbacExcludedResources).toContain('members')
    expect(tokenMatrix(second)?.rbacResourceOverrides?.roles?.title).toBe('Role policy')
    expect(tokenMatrix(first)?.rbacResourceOverrides).not.toBe(
      tokenMatrix(second)?.rbacResourceOverrides
    )
    expect(first.routes?.admin).toBe('/office')
    expect(second.routes?.admin).toBe('/dashboard')
    const stores = (config: Config) =>
      config.collections?.filter(({ custom }) => custom?.accessSuiteAuthStore) ?? []
    expect(stores(first).length).toBeGreaterThan(0)
    for (const [index, store] of stores(first).entries()) {
      expect(store.fields).not.toBe(stores(second)[index]?.fields)
      expect(tokenMatrix(first)?.rbacExcludedResources).toContain(store.slug)
    }
  })
})
