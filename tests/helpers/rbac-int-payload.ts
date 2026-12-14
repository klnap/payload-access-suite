import { randomBytes } from 'node:crypto'
import { accessSuite, getAccessSuite } from '@klnap/payload-access-suite'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { nodemailerAdapter } from '@payloadcms/email-nodemailer'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { buildConfig, getPayload, type Payload, type Plugin, type SanitizedConfig } from 'payload'
import { Pool } from 'pg'
import { extractPool } from '../../src/database/postgres/pg-host'
import { getRegisteredHost } from '../../src/payload/context/host-registry'

export const PAS_INT_SECRET = 'rbac-int-test-better-auth-secret-32ch'
const PAYLOAD_SECRET = 'rbac-int-test-payload-secret-32chars!'

export type RbacIntHandle = {
  payload: Payload
  config: SanitizedConfig
  /** Pass to `handleEndpoints` so REST calls reach this instance and not another file's cached one. */
  cacheKey: string
  destroy: () => Promise<void>
  reset: () => Promise<void>
}

/** Dedicated DB only — avoids wiping a shared app `DATABASE_URL`. */
function resolveIntDatabaseUrl(): string | undefined {
  return process.env.PAS_TEST_DATABASE_URL
}

const HOST_USERS_FIELDS = [{ name: 'email', type: 'email' as const }]

/**
 * Records every host hook stage in a process-level list. A rollback cannot undo this, so it stands in for an
 * external side effect (email, webhook, external storage). Tests set `globalThis.__pasProbe`.
 */
type ProbeArgs = {
  req?: { context?: Record<string, unknown>; transactionID?: unknown }
  operation?: string
}
const probe = (stage: string) => (args: ProbeArgs) => {
  ;(globalThis as { __pasProbe?: (event: Record<string, unknown>) => void }).__pasProbe?.({
    stage,
    operation: args.operation,
    dryRun: args.req?.context?.pasDryRun === true,
    transactional: args.req?.transactionID != null,
  })
}
const probeValue = (stage: string) => (args: ProbeArgs & { value?: unknown }) => {
  probe(stage)(args)
  return args.value
}
const probeDoc = (stage: string) => (args: ProbeArgs & { doc?: unknown }) => {
  probe(stage)(args)
  return args.doc
}
const probeData = (stage: string) => (args: ProbeArgs & { data?: unknown }) => {
  probe(stage)(args)
  return args.data
}

/** Application-owned profile fields for the extended host: required, defaulted, validated, hooked and nested. */
const EXTENDED_USER_FIELDS = [
  { name: 'jobTitle', type: 'text' as const, required: true, defaultValue: 'Contributor' },
  { name: 'badge', type: 'text' as const, required: true },
  {
    name: 'phone',
    type: 'text' as const,
    validate: (value: unknown) => (value === 'invalid' ? 'Phone is invalid' : true),
  },
  { name: 'department', type: 'select' as const, options: ['sales', 'support'] },
  { name: 'address', type: 'group' as const, fields: [{ name: 'city', type: 'text' as const }] },
  {
    name: 'code',
    type: 'text' as const,
    hooks: {
      beforeChange: [
        ({ value }: { value?: unknown }) =>
          typeof value === 'string' ? value.toUpperCase() : value,
      ],
    },
  },
  { name: 'internalNote', type: 'text' as const, access: { create: () => false } },
  {
    name: 'probed',
    type: 'text' as const,
    defaultValue: () => {
      probe('field.defaultValue')({})
      return 'default'
    },
    validate: (value: unknown) => {
      probe('field.validate')({})
      return value === 'bad' ? 'probed is invalid' : true
    },
    hooks: {
      beforeValidate: [probeValue('field.beforeValidate')],
      beforeChange: [probeValue('field.beforeChange')],
      afterChange: [probeValue('field.afterChange')],
      afterRead: [probeValue('field.afterRead')],
    },
  },
]

const EXTENDED_USER_HOOKS = {
  beforeValidate: [probeData('collection.beforeValidate')],
  beforeChange: [probeData('collection.beforeChange')],
  afterChange: [probeDoc('collection.afterChange')],
  afterOperation: [
    (args: { result?: unknown; operation?: string }) => {
      probe('collection.afterOperation')(args)
      return args.result
    },
  ],
}

/** Host-owned content collection — Access Suite wraps model + field access like a real CMS collection. */
const HOST_ARTICLES_COLLECTION = {
  slug: 'articles',
  admin: { useAsTitle: 'title' },
  fields: [
    { name: 'title', type: 'text' as const, required: true },
    { name: 'body', type: 'text' as const },
    { name: 'secret', type: 'text' as const },
    { name: 'public', type: 'checkbox' as const },
  ],
}

/** Host collection with drafts, for publish-grant tests. */
const HOST_POSTS_COLLECTION = {
  slug: 'posts',
  admin: { useAsTitle: 'title' },
  versions: { drafts: true },
  fields: [{ name: 'title', type: 'text' as const }],
}

/** Host public-read collection — plugin ∩ host for anonymous (M-6.2.6). */
const HOST_PAGES_COLLECTION = {
  slug: 'pages',
  admin: { useAsTitle: 'title' },
  access: { read: () => true },
  fields: [{ name: 'title', type: 'text' as const, required: true }],
}

const HOST_SITE_GLOBAL = {
  slug: 'site-settings',
  fields: [{ name: 'headline', type: 'text' as const }],
}

export const intDatabaseConfigured = Boolean(resolveIntDatabaseUrl())

async function wipeRbacTables(
  pool: ReturnType<typeof extractPool>,
  usersSlug: string,
  apiTokens: boolean
) {
  // SQL reset bypasses Payload hooks (e.g. protected user delete guard) for deterministic int isolation.
  await pool.query(
    `TRUNCATE TABLE pages, articles, posts, _posts_v, site_settings, invitations, ${usersSlug}_rels, ${usersSlug}, roles${apiTokens ? ', api_tokens' : ''} RESTART IDENTITY CASCADE`
  )
}

/**
 * Non-default users slug gets its own database: Payload's schema push prompts interactively
 * when the shared test database holds enums from another users collection.
 */
async function freshDatabaseUrl(connectionString: string): Promise<string> {
  const name = `pas_int_${randomBytes(6).toString('hex')}`
  const admin = new Pool({ connectionString })
  try {
    await admin.query(`CREATE DATABASE ${name}`)
  } finally {
    await admin.end()
  }
  const url = new URL(connectionString)
  url.pathname = `/${name}`
  return url.toString()
}

/** Auth Store tables (sessions, accounts, verifications, limits, ...) that exist in this database. */
async function wipeAuthTables(pool: ReturnType<typeof extractPool>) {
  const { rows } = await pool.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name LIKE 'pas\\_%'`
  )
  if (rows.length === 0) return
  // CASCADE: Payload's document-lock and preference relation tables carry a column per collection.
  const names = rows.map((row) => `"${String(row.table_name)}"`).join(', ')
  await pool.query(`TRUNCATE TABLE ${names} CASCADE`)
}

export async function createRbacIntPayload(options?: {
  otp?: boolean
  invitations?: boolean | { expiresIn?: number }
  /** Host auth collection slug; also used as `admin.user`. Defaults to `users`. */
  usersSlug?: string
  /** Exercise Payload's native auth collection shape used by real host applications. */
  nativeUsersAuth?: boolean
  /**
   * Localized host: `en` and `pl`, `_status` stored per locale (`localizeStatus`). The posts collection is
   * replaced by a localized-status variant so object-valued `_status` writes can be exercised.
   */
  localized?: boolean
  /** `apiTokens` is on by default in Access Suite; the helper turns it off unless requested. */
  apiTokens?: boolean
  /** Add native conditional public read access to articles for access-composition integration tests. */
  publicConditional?: boolean
  /** Test-only host audit hook for post-commit error-path coverage. */
  onAudit?: (event: Record<string, unknown>) => void
  /** Distinct Better Auth secret for same-process isolation tests. */
  secret?: string
  /** Reuse one Payload plugin result across configurations to verify instance-scoped bindings. */
  accessSuitePlugin?: Plugin
  /** Skip destructive test setup when a separate process attaches to an already prepared database. */
  resetOnCreate?: boolean
  /** Avoid schema push when a separate process attaches to an already prepared database. */
  pushSchema?: boolean
  /** Use host defaults, without specifying idType or allowIDOnCreate. */
  serial?: boolean
  /** Existing host collection with an application-owned text primary key. */
  customUserIds?: boolean
  /** Host users collection with application-owned profile fields (see EXTENDED_USER_FIELDS). */
  extendedUsers?: boolean
}): Promise<RbacIntHandle> {
  const baseUrl = resolveIntDatabaseUrl()
  if (!baseUrl) {
    throw new Error('PAS_TEST_DATABASE_URL required for integration tests')
  }

  const usersSlug = options?.usersSlug ?? 'users'
  // Variants that add collections (OTP, API tokens, localized, custom users slug) get their own database:
  // Payload's schema push cannot reconcile one shared database across different collection sets.
  const sharesDatabase =
    usersSlug === 'users' &&
    !options?.nativeUsersAuth &&
    !options?.localized &&
    !options?.apiTokens &&
    !options?.publicConditional &&
    !options?.serial &&
    !options?.customUserIds &&
    !options?.extendedUsers &&
    !options?.otp
  const connectionString = sharesDatabase ? baseUrl : await freshDatabaseUrl(baseUrl)

  process.env.DATABASE_URL = connectionString
  // Payload remembers the last schema it pushed for the whole process and skips the push when the next
  // instance has an identical one, even on a brand-new database. Force it so every instance gets its tables.
  process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = 'true'

  const key = `rbac-int-${randomBytes(8).toString('hex')}`

  const localizedPosts = {
    slug: 'posts',
    admin: { useAsTitle: 'title' },
    versions: { drafts: { autosave: false, localizeStatus: true } },
    fields: [{ name: 'title', type: 'text' as const, localized: true }],
  }
  const articles = options?.publicConditional
    ? {
        ...HOST_ARTICLES_COLLECTION,
        access: {
          read: () => ({ public: { equals: true } }),
        },
      }
    : HOST_ARTICLES_COLLECTION

  const config = await buildConfig({
    secret: PAYLOAD_SECRET,
    editor: lexicalEditor(),
    serverURL: 'http://rbac-int.test',
    ...(options?.localized
      ? {
          localization: {
            locales: [
              { code: 'en', label: 'English' },
              { code: 'pl', label: 'Polish' },
            ],
            defaultLocale: 'en',
            fallback: true,
          },
          experimental: { localizeStatus: true },
        }
      : {}),
    collections: [
      {
        slug: usersSlug,
        ...(options?.nativeUsersAuth ? { auth: true as const } : {}),
        ...(options?.extendedUsers ? { hooks: EXTENDED_USER_HOOKS } : {}),
        fields: options?.customUserIds
          ? [
              {
                name: 'id',
                type: 'text',
                defaultValue: () => `host-${randomBytes(8).toString('hex')}`,
              },
              ...HOST_USERS_FIELDS,
            ]
          : options?.extendedUsers
            ? [...HOST_USERS_FIELDS, ...EXTENDED_USER_FIELDS]
            : HOST_USERS_FIELDS,
      },
      articles,
      HOST_PAGES_COLLECTION,
      options?.localized ? localizedPosts : HOST_POSTS_COLLECTION,
    ],
    globals: [HOST_SITE_GLOBAL],
    admin: { user: usersSlug },
    email: nodemailerAdapter({
      defaultFromAddress: 'noreply@rbac-int.test',
      defaultFromName: 'RBAC Int',
      transportOptions: { jsonTransport: true },
    }),
    db: postgresAdapter({
      ...(options?.serial ? {} : { idType: 'uuid', allowIDOnCreate: true }),
      pool: { connectionString },
      push: options?.pushSchema ?? true,
    }),
    plugins: [
      options?.accessSuitePlugin ??
        accessSuite({
          secret: options?.secret ?? PAS_INT_SECRET,
          auth: { emailAndPassword: { otp: options?.otp } },
          invitations: options?.invitations ?? true,
          apiTokens: options?.apiTokens === true,
          ...(options?.onAudit ? { onAudit: options.onAudit } : {}),
        }),
    ],
  })

  const payload = await getPayload({ config, key })
  getAccessSuite(payload)
  const hostWithLockPool = getRegisteredHost(payload) as ReturnType<typeof getRegisteredHost> & {
    lockPool?: { end?: () => Promise<void> }
  }

  const pool = extractPool(payload)

  async function reset() {
    await wipeAuthTables(pool)
    await wipeRbacTables(pool, usersSlug, Boolean(options?.apiTokens))
  }

  async function destroy() {
    const results = await Promise.allSettled([
      Promise.resolve(payload.db.destroy?.()),
      pool.end?.() ?? Promise.resolve(),
      hostWithLockPool.lockPool?.end?.() ?? Promise.resolve(),
    ])
    const failure = results.find((result) => result.status === 'rejected')
    if (failure?.status === 'rejected') throw failure.reason
  }

  if (options?.resetOnCreate !== false) await reset()

  return { payload, config, cacheKey: key, destroy, reset }
}

export async function createEditorRole(
  payload: Payload,
  collections: Record<string, Record<string, boolean>> = {}
): Promise<string> {
  const suffix = randomBytes(4).toString('hex')
  const role = await payload.create({
    collection: 'roles',
    data: {
      name: `Editor-${suffix}`,
      permissions: { collections, globals: {}, register: {} },
    },
    overrideAccess: true,
  })
  return String(role.id)
}
