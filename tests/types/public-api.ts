// @ts-expect-error actor is no longer a public export
import type { Actor } from '@klnap/payload-access-suite'

type RemovedActor = Actor
void (null as unknown as RemovedActor)

// @ts-expect-error runExpireStaleInvitations moved to api.invitations.expireStale
type RemovedExpireHelper = typeof import('@klnap/payload-access-suite').runExpireStaleInvitations
// @ts-expect-error the /permissions entrypoint was replaced by api.permissions
type RemovedPermissionsEntry = typeof import('@klnap/payload-access-suite/permissions')
// @ts-expect-error route helpers live in /paths only
type RootRouteHelper = typeof import('@klnap/payload-access-suite').ACCESS_SUITE_AUTH_ROUTES
type PathsRouteHelper = typeof import('@klnap/payload-access-suite/paths').ACCESS_SUITE_AUTH_ROUTES
void (null as unknown as [
  RemovedExpireHelper,
  RemovedPermissionsEntry,
  RootRouteHelper,
  PathsRouteHelper,
])

import {
  type AccessSuiteApi,
  type AccessSuiteConfig,
  accessSuite,
  bootstrapSuperAdmin,
  definePermissionModel,
  type EmailOptions,
  getAccessSuite,
  type PermissionModel,
  type PermissionModelField,
  type PermissionRequirements,
  type RolePermissions,
  type SessionView,
} from '@klnap/payload-access-suite'
import type {
  EmailEnrichData,
  EmailLocaleOptions,
  EmailThemeColors,
  EmailThemeFooter,
  EmailThemeProvider,
} from '@klnap/payload-access-suite/email'
import type { Payload, PayloadRequest } from 'payload'
import { createElement } from 'react'

const secret = 's'.repeat(32)

// Minimal and common configurations infer without redundant enable flags.
accessSuite({ secret })
accessSuite()
accessSuite({})
accessSuite({ invitations: false })
accessSuite({
  secret,
  auth: { emailAndPassword: { otp: true } },
  session: { expiresIn: 604_800, updateAge: 86_400, freshAge: 86_400 },
  invitations: { expiresIn: 86_400 },
  apiTokens: true,
  permissions: {
    models: [{ id: 'reports', label: 'Reports' }],
    matrix: {
      categories: [{ id: 'content', title: 'Content' }],
      resources: { pages: { category: 'content' } },
    },
  },
})

const derived: AccessSuiteConfig = {
  secret,
  auth: { emailAndPassword: { otp: true } },
  permissions: {
    models: ({ config }) =>
      config.collections?.some(({ slug }) => slug === 'reports')
        ? [{ id: 'reports', label: 'Reports' }]
        : [],
    extensions: [({ models }) => (models.length ? [{ id: 'analytics', label: 'Analytics' }] : [])],
  },
}
void derived

// @ts-expect-error Login OTP accepts a boolean and always uses six digits.
accessSuite({ auth: { emailAndPassword: { otp: { length: 8 } } } })

// @ts-expect-error Password recovery is standard Access Suite functionality.
accessSuite({ auth: { emailAndPassword: { forgotPassword: false } } })

const satisfiesConfig = {
  secret,
  invitations: true,
  apiTokens: false,
  admin: { accessHub: false },
  rateLimit: {
    sourceAddress: (request) => request.headers.get('x-trusted-client-ip') ?? undefined,
  },
} satisfies AccessSuiteConfig
void satisfiesConfig

const emailOptions: EmailOptions = {
  brandName: 'Reports',
  templates: {
    invitation: (props) => createElement('a', { href: props.data.inviteUrl }, 'Accept invitation'),
  },
}
void emailOptions

const emailLocale: EmailLocaleOptions = { defaultLocale: 'en' }
const emailColors: EmailThemeColors = { primary: '#111111' }
const emailFooter: EmailThemeFooter = { line: 'Reports' }
const emailTheme: EmailThemeProvider = () => ({ ...emailColors, footer: emailFooter })
const emailEnrichers: EmailEnrichData = {
  invitation: ({ data }) => ({ invitationId: data.appName }),
}
void [emailLocale, emailTheme, emailEnrichers]

const model: PermissionModel = { id: 'reports', label: 'Reports' }
const definedModel = definePermissionModel({
  id: 'reports',
  label: 'Reports',
  ops: ['read', 'manage'],
})
const field: PermissionModelField = { path: 'title', label: 'Title' }
void [model, definedModel, field]

// @ts-expect-error The native accessor replaced the initialization wrapper.
import { getPayloadWithAccessSuite } from '@klnap/payload-access-suite'

void getPayloadWithAccessSuite
// @ts-expect-error The internal auth-handler surface is no longer public.
type RemovedSurface = import('@klnap/payload-access-suite').Surface
// @ts-expect-error The native accessor requires no augmented Payload type.
type RemovedPayloadWrapper = import('@klnap/payload-access-suite').PayloadWithAccessSuite
void (null as unknown as RemovedSurface | RemovedPayloadWrapper)

function useNativePayload(payload: Payload, req: PayloadRequest) {
  const api: AccessSuiteApi = getAccessSuite(payload)
  checkOperations(api)
  void getAccessSuite(req.payload).sessions.list({ targetUserId: 1, headers: req.headers })
  // @ts-expect-error The accessor returns the API directly.
  void api.api
  // @ts-expect-error Native instances need no Access Suite attachment.
  void payload.accessSuite
}
void useNativePayload
function checkPermissions(api: AccessSuiteApi, req: PayloadRequest) {
  const principal = { type: 'human', isActive: true, authChannel: 'ba-admin-session', roles: [] }
  // Collections, globals and custom models are addressed by identifier alone, in one requirements object.
  const allowed: boolean = api.permissions.can(principal, { settings: { read: true } })
  void api.permissions.can(req.user, {
    articles: { read: true, update: ['title', 'description', 'seo.title'], publish: true },
    settings: { read: true },
    reports: { manage: true },
  })
  void api.permissions.canAccessAdmin(null)
  void api.permissions.isSuperAdmin(req.user)
  void allowed
  // The namespace is exactly isSuperAdmin, canAccessAdmin and can: this record needs every key and allows no other.
  type Methods = keyof AccessSuiteApi['permissions']
  const allMethods: Record<Methods, true> = { isSuperAdmin: true, canAccessAdmin: true, can: true }
  void allMethods
  // @ts-expect-error evaluation only: the namespace offers no mutation
  void api.permissions.grant
  // @ts-expect-error removed: use can(user, { articles: { read: true } })
  void api.permissions.canAccessCollection
  // @ts-expect-error removed: use can(user, { settings: { update: true } })
  void api.permissions.canAccessGlobal
  // @ts-expect-error removed: use can(user, { reports: { manage: true } })
  void api.permissions.canAccessModel
  // @ts-expect-error removed: use can(user, { reports: { read: ['summary'] } })
  void api.permissions.canAccessModelField
  // @ts-expect-error removed: the effective grant document is no longer exposed
  void api.permissions.effective
}
void checkPermissions

// The stored role-grant document stays public: hosts seed and read it. It is separate from requirements.
const storedGrants: RolePermissions = {
  collections: { articles: { read: true, fields: { title: { update: true } } } },
  globals: { settings: { read: true } },
  register: { reports: { manage: true } },
}
void storedGrants

function checkRequirements(api: AccessSuiteApi, user: PayloadRequest['user']) {
  // Readonly requirements and readonly field arrays.
  const fixed = { articles: { update: ['title'] as const } } as const
  void api.permissions.can(user, fixed)
  const requirements: PermissionRequirements = { articles: { read: true } }
  void api.permissions.can(user, requirements)
  // Dynamically constructed field arrays and custom operation names are plain strings.
  const fields: string[] = ['title']
  fields.push('description')
  const operation: string = 'manage'
  void api.permissions.can(user, { articles: { update: fields }, reports: { [operation]: true } })
  // Nullable and undefined users.
  void api.permissions.can(null, { articles: { read: true } })
  void api.permissions.can(undefined, { articles: { read: true } })
  // @ts-expect-error false is not a requirement
  void api.permissions.can(user, { articles: { read: false } })
  // @ts-expect-error null is not a requirement
  void api.permissions.can(user, { articles: { read: null } })
  // @ts-expect-error numbers are not requirements
  void api.permissions.can(user, { articles: { read: 1 } })
  // @ts-expect-error field lists hold paths, not booleans
  void api.permissions.can(user, { articles: { update: [true] } })
  // @ts-expect-error a resource maps operations to requirements
  void api.permissions.can(user, { articles: true })
  // @ts-expect-error requirements are required
  void api.permissions.can(user)
  // @ts-expect-error the result is a synchronous boolean
  const asPromise: Promise<boolean> = api.permissions.can(user, { articles: { read: true } })
  void asPromise
}
void checkRequirements

// Payload-generated shapes: serial (number ids) and UUID (string ids), populated and unpopulated roles.
type GeneratedRole<Id> = {
  id: Id
  name: string
  permissions?: { collections?: { articles?: { read?: boolean | null } | null } | null } | null
  updatedAt: string
  createdAt: string
}
type GeneratedUser<Id> = {
  id: Id
  email: string
  firstName: string
  lastName: string
  /** Host-defined fields keep their native generated types. */
  jobTitle?: string | null
  roles?: (Id | GeneratedRole<Id>)[] | null
  isActive?: boolean | null
  collection: 'users'
}
function checkGeneratedUsers(
  api: AccessSuiteApi,
  serial: GeneratedUser<number>,
  uuid: GeneratedUser<string>,
  unpopulated: GeneratedUser<string> | null
) {
  void [
    api.permissions.can(serial, { articles: { read: true } }),
    api.permissions.can(uuid, { articles: { read: true, update: ['title'] } }),
    api.permissions.can(unpopulated, { articles: { read: true } }),
    api.permissions.canAccessAdmin(unpopulated),
    api.permissions.isSuperAdmin(uuid),
  ]
}
void checkGeneratedUsers
const sessionView = null as unknown as SessionView
void sessionView

function checkBootstrap(payload: Payload) {
  void bootstrapSuperAdmin(payload, {
    email: 'admin@example.test',
    password: 'a-strong-secret',
    firstName: 'Joe',
    lastName: 'Doe',
    data: { jobTitle: 'Content Manager' },
  })
  // @ts-expect-error both names are required for the initial Super Admin
  void bootstrapSuperAdmin(payload, {
    email: 'admin@example.test',
    password: 'x',
    firstName: 'Joe',
  })
}
void checkBootstrap

function checkOperations(api: AccessSuiteApi) {
  void api.users.create({
    email: 'person@example.test',
    firstName: 'Person',
    lastName: 'Tester',
    roleIds: [1],
  })
  void api.users.create({
    email: 'person@example.test',
    firstName: 'Person',
    lastName: 'Tester',
    roleIds: [1],
    skipInvite: true,
  })
  void api.users.create({
    email: 'person@example.test',
    firstName: 'Person',
    lastName: 'Tester',
    roleIds: [1],
    skipInvite: true,
    idempotencyKey: 'key',
  })
  void api.users.create({
    email: 'person@example.test',
    firstName: 'Person',
    lastName: 'Tester',
    roleIds: [1],
    skipInvite: true,
    id: 2,
    // @ts-expect-error direct provisioning has no actor input
    actor: { type: 'human', userId: 2 },
  })
  void api.users.create({
    email: 'person@example.test',
    firstName: 'Person',
    lastName: 'Tester',
    roleIds: ['role-id'],
    // @ts-expect-error roleIds is the only supported role-assignment input
    roleId: 'role',
  })
  // Application-owned data for the host's own users fields, beside the identity.
  void api.users.create({
    email: 'person@example.test',
    firstName: 'Person',
    lastName: 'Tester',
    roleIds: [1],
    data: { jobTitle: 'Content Manager', department: 'Marketing' },
  })
  // @ts-expect-error the managed fullName contract is gone
  void api.users.create({ email: 'person@example.test', fullName: 'Person Tester', roleIds: [1] })
  // @ts-expect-error both names are required
  void api.users.create({ email: 'person@example.test', firstName: 'Person', roleIds: [1] })
  void api.users.create({
    email: 'person@example.test',
    firstName: 'Person',
    lastName: 'Tester',
    roleIds: [1],
    // @ts-expect-error data holds user fields, not a list
    data: ['jobTitle'],
  })
  void api.users.delete({ userId: 2 })
  void api.users.setRoles({ userId: 2, roleIds: [1, 'role-id'] })
  // @ts-expect-error protected user role changes are identified by userId and full roleIds
  void api.users.setRoles({ userId: 2, roles: [1] })
  // @ts-expect-error deletion does not accept an actor
  void api.users.delete({ userId: 2, actor: { type: 'human', userId: 3 } })
  void api.sessions.list({ targetUserId: 'user-id', headers: new Headers() })
  void api.sessions.revokeAll({ targetUserId: 'user-id' })
  void api.invitations.issue({
    email: 'person@example.test',
    firstName: 'Person',
    lastName: 'Example',
    roleIds: ['role-id'],
    reason: 'create',
    data: { jobTitle: 'Editor' },
  })
  void api.invitations.issue({
    email: 'person@example.test',
    roleIds: ['role-id'],
    // @ts-expect-error roleIds is the only supported role-assignment input
    roleId: 'role',
    reason: 'create',
  })
  // @ts-expect-error user creation requires at least one role assignment
  void api.users.create({
    email: 'person@example.test',
    firstName: 'Person',
    lastName: 'Tester',
  })
  // @ts-expect-error invitation issuance requires at least one role assignment
  void api.invitations.issue({
    email: 'person@example.test',
    reason: 'create',
  })
  void api.invitations.expire({ invitationId: 3 })
  void api.invitations.expireStale()
  void api.invitations.expireStale({ limit: 100, now: new Date() })
  void api.invitations.expireStale().then((result) => result.expired.length + result.errors.length)
  void api.invitations.revoke({ invitationId: 3 })
  void api.passwords.sendReset({ userId: 2 })
  void api.passwords.sendSet({ userId: 'native-user', redirectTo: 'https://app.example.test/set' })
  // @ts-expect-error only authenticated native calls can carry attribution
  void api.passwords.sendReset({ userId: 2, actor: { type: 'human', userId: 3 } })
  // @ts-expect-error only authenticated native calls can carry attribution
  void api.passwords.sendSet({ userId: 2, actor: { type: 'human', userId: 3 } })
  // @ts-expect-error public revoke has no selectable authorization context
  void api.invitations.revoke({ invitationId: 3, actor: { type: 'human', userId: 3 } })
  void api.invitations
    .accept({ invitationId: 'inv-id', token: 'single-use-token' })
    .then((result) => {
      if ('error' in result && result.error === 'invalid_password') void result.message
      if ('status' in result && result.status) void result.userId
    })
  void api.passwords
    .set({ userId: 'user-id', password: 'Strong-Password-9!' })
    .then(({ status }) => status)
  void api.passwords.requestEmail({ email: 'person@example.test' })
  // @ts-expect-error the flat pre-redesign API is intentionally removed
  void api.createSharedUser
}
void checkOperations

// @ts-expect-error mandatory email/password authentication cannot be disabled
const noHumanLogin: AccessSuiteConfig = { secret, auth: { emailAndPassword: { enabled: false } } }
void noHumanLogin
const oldOtpShape: AccessSuiteConfig = {
  secret,
  // @ts-expect-error OTP options use object presence, not the removed enabled flag
  auth: { emailAndPassword: { otp: { enabled: true } } },
}
void oldOtpShape
// @ts-expect-error unsupported authentication methods are not accepted
const futureMethod: AccessSuiteConfig = { secret, auth: { passkey: true } }
void futureMethod
// @ts-expect-error modules was an implementation-shaped option and is removed
const oldModules: AccessSuiteConfig = { secret, modules: { apiTokens: false } }
void oldModules
// @ts-expect-error obsolete flat OTP configuration is intentionally removed
const oldMethods: AccessSuiteConfig = { secret, methods: { emailAndPassword: { otp: true } } }
void oldMethods
// @ts-expect-error invitation expiry is now nested under invitations
const oldInvitationExpiry: AccessSuiteConfig = { secret, invitationExpiresIn: 120 }
void oldInvitationExpiry
const oldThrottling: AccessSuiteConfig = {
  secret,
  // @ts-expect-error throttle configuration was renamed to rateLimit
  throttling: { clientIpHeader: 'x-forwarded-for' },
}
void oldThrottling
// @ts-expect-error translations are configured through native Payload i18n
const oldTranslations: AccessSuiteConfig = { secret, translations: { pl: {} } }
void oldTranslations
// @ts-expect-error Payload's admin.user and collections own user collection configuration
const oldUsersOverride: AccessSuiteConfig = { secret, users: { slug: 'staff' } }
void oldUsersOverride
// @ts-expect-error Access Hub visibility is configured by its UI name, not as disabling users
const misleadingAdminUsers: AccessSuiteConfig = { secret, admin: { users: false } }
void misleadingAdminUsers
// @ts-expect-error API Tokens expose no speculative options yet
const tokenOptions: AccessSuiteConfig = { secret, apiTokens: {} }
void tokenOptions
