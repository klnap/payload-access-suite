import type { CollectionConfig, Config, Payload, Plugin } from 'payload'
import { deepMergeSimple, parsePayloadComponent } from 'payload/shared'
import { adminViewMetaTitleEn } from '../admin/admin-view-meta-title'
import type { FooterItem } from '../admin/footer/types'
import type { BetterAuthInstance } from '../better-auth/auth-users'
import { createBetterAuthEndpoints } from '../better-auth/payload-endpoint'
import { createAuthStoreCollectionsFromOptions } from '../better-auth/persistence/payload/auth-store-collections'
import {
  buildResourceOverrides,
  type RbacMatrixCategory,
  type RbacResourceOptions,
  validateMatrixCategories,
} from '../core/rbac/matrix-categories'
import {
  addPermissionResources,
  buildPermissionCatalog,
  type PermissionCatalog,
} from '../core/rbac/permission-catalog'
import { API_TOKENS_COLLECTION_SLUG } from '../core/rbac/principals'
import type { NormalizedRbacRegisterItem } from '../core/rbac/register-model'
import { createAccountModule } from '../modules/account/module'
import { createApiTokensModule } from '../modules/api-tokens/module'
import type { LoginFlags } from '../modules/auth/index'
import { createAuthModule } from '../modules/auth/module'
import { bootstrap } from '../modules/bootstrap/module'
import { createInvitationsModule } from '../modules/invitations/module'
import { supersedePendingInvitationsForUser } from '../modules/invitations/services/supersede-user-invitations'
import { createRbacModule } from '../modules/rbac/module'
import { createSessionsModule } from '../modules/sessions/module'
import { guardReferencedBlocks } from '../modules/users/collections/patch/dry-run'
import { patchOwnedUsersCollection } from '../modules/users/collections/patch-owned-users-collection'
import { users } from '../modules/users/module'
import { resolveUsersSlug } from '../payload/collections/resolve-users-slug'
import { getAccessSuite, unregisterRuntime } from '../payload/context/access-suite-surface'
import { getRegisteredHost } from '../payload/context/host-registry'
import { assertLoginOtpCanBeDelivered } from '../shared/email/delivery/deliver-payload-email'
import { accessSuiteTranslationsFor } from '../shared/i18n/translations'
import { ACCESS_BASE_PATH } from '../shared/paths/access-paths'
import { ACCOUNT_BASE_PATH, ACCOUNT_SESSIONS_PATH } from '../shared/paths/account-paths'
import { SESSION_ENDED_PATH, SIGN_OUT_PATH } from '../shared/paths/auth-view-paths'
import { findAdminViewRouteConflict } from './config/admin-view-route-conflict'
import { assertNoOwnedTableCollision } from './config/table-collisions'
import type { RateLimitOptions } from './config/types'
import type { Module } from './module'
import { validateModuleRegistry } from './runtime/module-registry'
import {
  applyGlobalsAccess,
  applyHostCollectionsAccess,
  applyOwnedPackageCollections,
} from './wrap-config-access'

export type { LoginFlags } from '../modules/auth/index'

export function createPayloadPlugin(args: {
  apiTokenSecret: string
  getAuth: (payload: Payload) => BetterAuthInstance
  loginFlags: LoginFlags
  register?: NormalizedRbacRegisterItem[]
  resolveRegister?: (config: Config) => NormalizedRbacRegisterItem[]
  categories?: RbacMatrixCategory[]
  /** Resolved presentation overrides from `permissions.matrix.resources`. */
  resources?: Record<string, RbacResourceOptions>
  invitations: boolean
  apiTokens: boolean
  footerItems?: readonly FooterItem[]
  adminAccessHub?: boolean
  sourceAddress?: RateLimitOptions['sourceAddress']
  onReady: (payload: Payload, usersSlug: string, catalog: PermissionCatalog) => Promise<void>
}): Plugin {
  return (incoming: Config): Config => {
    if (incoming.routes?.api && incoming.routes.api !== '/api') {
      throw new Error(
        `payload-access-suite: routes.api "${incoming.routes.api}" is unsupported; Access Suite authentication is mounted under "/api/access-suite/auth"`
      )
    }
    const usersSlug = resolveUsersSlug(incoming)
    const register = args.resolveRegister?.(incoming) ?? args.register ?? []
    if (incoming.custom && 'accessSuite' in incoming.custom) {
      throw new Error(
        'payload-access-suite: config.custom.accessSuite is reserved; remove the conflicting value or duplicate accessSuite() installation'
      )
    }
    const hostCollections = incoming.collections ?? []
    if (hostCollections.some(({ slug }) => slug === 'access-suite')) {
      throw new Error(
        'payload-access-suite: collection slug "access-suite" is reserved by the Better Auth API route /api/access-suite/auth/*'
      )
    }

    // Module collections share the resolved matrix options for this host configuration. Fill the
    // presentation map once the native definitions are available, before returning config.
    const resourceOverrides: Record<string, RbacResourceOptions> = {}
    const authStore = createAuthStoreCollectionsFromOptions({ loginOtp: args.loginFlags.loginOtp })
    const rbac = createRbacModule(
      register,
      args.categories,
      resourceOverrides,
      usersSlug,
      authStore.map(({ slug }) => slug)
    )
    const invitations = args.invitations
      ? createInvitationsModule(args.getAuth, args.sourceAddress)
      : undefined
    const auth = createAuthModule({
      usersSlug,
      sourceAddress: args.sourceAddress,
    })
    // One catalog of permission resources for evaluation, token grants and the token UI. Host resources go in now;
    // Access Suite's own collections are added once the users collection is patched. A collision between a
    // collection slug, a global slug and a model id is refused here, at configuration.
    const ownedSlugs = new Set([
      ...(rbac.collections ?? []).map(({ slug }) => slug),
      ...(invitations?.collections ?? []).map(({ slug }) => slug),
      usersSlug,
      ...authStore.map(({ slug }) => slug),
      API_TOKENS_COLLECTION_SLUG,
    ])
    const catalog = buildPermissionCatalog({
      blocks: incoming.blocks,
      collections: hostCollections as never,
      globals: (incoming.globals ?? []) as never,
      models: register,
      ownedCollections: ownedSlugs,
    })
    const apiTokens = args.apiTokens
      ? createApiTokensModule({
          secret: args.apiTokenSecret,
          usersSlug,
          catalog,
          register,
          categories: args.categories,
          resourceOverrides,
          excludedCollections: new Set([
            ...(rbac.collections ?? []).map(({ slug }) => slug),
            ...(invitations?.collections ?? []).map(({ slug }) => slug),
            usersSlug,
            ...authStore.map(({ slug }) => slug),
          ]),
        })
      : undefined
    // Endpoint precedence stays bridge, invitations, recovery, sessions, then account.
    // These are already constructed resources, so activation checks do not sort them.
    const modules: Module[] = [
      rbac,
      ...(invitations ? [invitations] : []),
      auth,
      bootstrap,
      users,
      ...(apiTokens ? [apiTokens] : []),
      createSessionsModule(usersSlug),
      createAccountModule(),
    ]
    validateModuleRegistry(modules)

    const moduleCollections = modules.flatMap((module) => module.collections ?? [])
    const packageOwned = new Set<string>()
    const declaredSlugs = new Set([usersSlug, ...hostCollections.map(({ slug }) => slug)])
    for (const collection of moduleCollections) {
      if (declaredSlugs.has(collection.slug)) {
        throw new Error(
          `payload-access-suite: collection slug "${collection.slug}" is reserved by an enabled Access Suite module`
        )
      }
      declaredSlugs.add(collection.slug)
      packageOwned.add(collection.slug)
    }
    for (const store of authStore) {
      if (declaredSlugs.has(store.slug)) {
        throw new Error(
          `payload-access-suite: collection slug "${store.slug}" is reserved for the Auth Store`
        )
      }
      declaredSlugs.add(store.slug)
    }
    assertNoOwnedTableCollision(
      [...hostCollections, ...(incoming.globals ?? [])],
      [...moduleCollections, ...authStore]
    )
    Object.assign(
      resourceOverrides,
      buildResourceOverrides({
        collections: [...hostCollections, ...moduleCollections],
        globals: incoming.globals ?? [],
        models: register,
        plugin: args.resources ?? {},
      })
    )

    const accessSuiteEndpoints = [
      ...createBetterAuthEndpoints((payload, request) => args.getAuth(payload).handler(request)),
      ...modules.flatMap((module) => module.endpoints ?? []),
    ]
    const accessSuiteEndpointKeys = new Set<string>()
    for (const endpoint of accessSuiteEndpoints) {
      const key = `${endpoint.method.toUpperCase()} ${endpoint.path}`
      if (accessSuiteEndpointKeys.has(key)) {
        throw new Error(`payload-access-suite: duplicate Access Suite endpoint ${key}`)
      }
      accessSuiteEndpointKeys.add(key)
    }
    for (const endpoint of incoming.endpoints ?? []) {
      const key = `${endpoint.method?.toUpperCase()} ${endpoint.path}`
      if (accessSuiteEndpointKeys.has(key)) {
        throw new Error(`payload-access-suite: endpoint ${key} conflicts with a host endpoint`)
      }
      if (
        endpoint.path === '/access-suite/auth' ||
        endpoint.path.startsWith('/access-suite/auth/')
      ) {
        throw new Error(
          `payload-access-suite: endpoint path "${endpoint.path}" conflicts with reserved Better Auth route /access-suite/auth/*`
        )
      }
    }

    let collections: CollectionConfig[] = [...hostCollections, ...moduleCollections, ...authStore]
    packageOwned.add(usersSlug)

    const usersFields = hostCollections.find(({ slug }) => slug === usersSlug)?.fields ?? []
    const definitions = incoming.blocks && guardReferencedBlocks(incoming.blocks, usersFields)
    const blocks = new Map(definitions?.map((block) => [block.slug, block]))
    const usersIdx = collections.findIndex((c) => c.slug === usersSlug)
    if (usersIdx >= 0) {
      const usersCollection = collections[usersIdx]
      if (usersCollection === undefined)
        throw new Error('payload-access-suite: users collection not found')
      collections[usersIdx] = patchOwnedUsersCollection(usersCollection, {
        blocks,
        usersSlug,
        loginFlags: args.loginFlags,
        getAuth: args.getAuth,
        apiTokenSecret: args.apiTokens ? args.apiTokenSecret : undefined,
        revokeAllSessions: async (payload, userId) => {
          await getAccessSuite(payload).sessions.revokeAll({ targetUserId: userId })
        },
        supersedeInvitations: async (payload, userId) => {
          await supersedePendingInvitationsForUser(getRegisteredHost(payload), userId)
        },
      })
    }

    addPermissionResources(catalog, {
      blocks: incoming.blocks,
      collections: collections.filter(({ slug }) => packageOwned.has(slug)) as never,
      ownedCollections: packageOwned,
    })

    collections = applyOwnedPackageCollections(collections, packageOwned, usersSlug)
    collections = applyHostCollectionsAccess(collections, packageOwned, usersSlug, blocks)
    const globals = applyGlobalsAccess([...(incoming.globals ?? [])], usersSlug, blocks)
    validateMatrixCategories(args.categories, resourceOverrides, {
      collections: collections.map((c) => c.slug),
      globals: globals.map((g) => g.slug),
      models: register.map((m) => m.id),
    })

    const admin = { ...(incoming.admin ?? {}) }
    admin.toast = { ...admin.toast, position: 'bottom-right' }
    admin.routes = {
      ...(admin.routes ?? {}),
      // Stock `/reset/:token` bypasses custom views — the custom `/reset-password?token=` route replaces it.
      reset: '/__pas_reset_disabled__',
      logout: SIGN_OUT_PATH,
      inactivity: SESSION_ENDED_PATH,
      forgot: admin.routes?.forgot ?? '/forgot',
    }
    if (!admin.avatar) {
      admin.avatar = {
        Component: '@klnap/payload-access-suite/client#HeaderAccountHide',
      }
    }
    const components = { ...(admin.components ?? {}) }
    const stylesPath = '@klnap/payload-access-suite/client#AdminStyles'
    const providers = [...(components.providers ?? [])]
    if (
      !providers.some(
        (entry) => (typeof entry === 'string' ? entry : entry ? entry.path : '') === stylesPath
      )
    ) {
      providers.push(stylesPath)
    }
    components.providers = providers

    const afterNav = [...(components.afterNav ?? [])]
    const sessionGuardPath = '@klnap/payload-access-suite/client#AdminSessionGuard'
    if (!afterNav.includes(sessionGuardPath)) {
      afterNav.unshift(sessionGuardPath)
    }
    const hasUserFooter = afterNav.some((entry) => {
      const path = typeof entry === 'string' ? entry : entry ? entry.path : ''
      return path.endsWith('#UserFooter') || path.endsWith('#UserFooterRsc')
    })
    if (!hasUserFooter) {
      afterNav.push({
        path: '@klnap/payload-access-suite/rsc#UserFooterRsc',
        serverProps: { footerItems: args.footerItems ?? [] },
      })
    }
    components.afterNav = afterNav

    const dependencies = { ...(admin.dependencies ?? {}) }
    for (const item of args.footerItems ?? []) {
      if (item.type !== 'action') continue
      const parsed = parsePayloadComponent(item.Component)
      if (!parsed) continue
      const key = `payload-access-suite.footer.${item.id}`
      const path = `${parsed.path}#${parsed.exportName}`
      const existing = dependencies[key]
      if (existing && (existing.type !== 'component' || existing.path !== path)) {
        throw new Error(`payload-access-suite: admin dependency key "${key}" is already in use`)
      }
      // Keep any native component props already registered by the host under this key.
      if (!existing) dependencies[key] = { type: 'component', path }
    }
    if (Object.keys(dependencies).length > 0) admin.dependencies = dependencies
    else delete admin.dependencies

    const reservedViewPaths = [
      ACCOUNT_BASE_PATH,
      ACCOUNT_SESSIONS_PATH,
      ...(args.adminAccessHub !== false ? [ACCESS_BASE_PATH] : []),
      SIGN_OUT_PATH,
      SESSION_ENDED_PATH,
      '/reset-password',
      '/set-password',
      '/invite/accept',
    ]
    const accessSuiteViews: NonNullable<Module['views']> = {}
    const views = [
      ...modules.map((module) => module.views ?? {}),
      args.adminAccessHub === false
        ? {}
        : {
            access: {
              Component: '@klnap/payload-access-suite/rsc#AccessHub',
              path: ACCESS_BASE_PATH,
              meta: { title: adminViewMetaTitleEn('accessSuite:rbac:accessNav') },
            },
          },
    ]
    for (const entries of views) {
      for (const [key, view] of Object.entries(entries)) {
        if (Object.hasOwn(accessSuiteViews, key)) {
          throw new Error(`payload-access-suite: duplicate Access Suite Admin view key "${key}"`)
        }
        const path = view && 'path' in view ? view.path : undefined
        if (
          typeof path === 'string' &&
          Object.values(accessSuiteViews).some(
            (other) => other && 'path' in other && other.path === path
          )
        ) {
          throw new Error(`payload-access-suite: duplicate Access Suite Admin view path "${path}"`)
        }
        accessSuiteViews[key] = view
      }
    }
    const conflictingViewKey = Object.keys(components.views ?? {}).find(
      (key) => key === 'accountSecurity' || Object.hasOwn(accessSuiteViews, key)
    )
    if (conflictingViewKey) {
      throw new Error(
        `payload-access-suite: Admin view key "${conflictingViewKey}" is reserved by Access Suite`
      )
    }
    const conflictingViewPath = findAdminViewRouteConflict(
      components.views ?? {},
      reservedViewPaths
    )
    if (conflictingViewPath) {
      throw new Error(
        `payload-access-suite: Admin view path "${conflictingViewPath}" conflicts with a reserved Access Suite route`
      )
    }
    components.views = { ...components.views, ...accessSuiteViews }
    admin.components = components
    if (!admin.user) admin.user = usersSlug

    const prevOnInit = incoming.onInit
    const endpoints = [...(incoming.endpoints ?? []), ...accessSuiteEndpoints]

    const languages = new Set([
      'en',
      ...Object.keys(incoming.i18n?.supportedLanguages ?? {}),
      ...Object.keys(incoming.i18n?.translations ?? {}),
    ])
    const defaults = Object.fromEntries(
      [...languages].map((language) => [language, accessSuiteTranslationsFor(language)])
    )
    const i18n = {
      ...incoming.i18n,
      translations: deepMergeSimple(defaults, incoming.i18n?.translations ?? {}),
    }

    return {
      ...incoming,
      ...(definitions ? { blocks: definitions } : {}),
      collections,
      globals,
      admin,
      i18n,
      endpoints,
      custom: {
        ...(incoming.custom ?? {}),
        accessSuite: {
          login: {
            loginOtp: args.loginFlags.loginOtp,
          },
          register,
        },
      },
      onInit: async (payload) => {
        try {
          assertLoginOtpCanBeDelivered(payload, args.loginFlags.loginOtp)
          await args.onReady(payload, usersSlug, catalog)
          const { assertSuperAdminOrAllowBootstrap } = await import(
            '../modules/bootstrap/services/bootstrap-super-admin'
          )
          await assertSuperAdminOrAllowBootstrap(payload)
          if (prevOnInit) await prevOnInit(payload)
        } catch (error) {
          unregisterRuntime(payload)
          throw error
        }
      },
    }
  }
}
