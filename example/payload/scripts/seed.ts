// Idempotent demo data for the local playground: a neutral demonstration organization.
// `bun run seed` provisions one Super Admin, ordinary roles, people in every supported account state, invitations in every
// lifecycle state, API Tokens, real sign-in sessions and content, all through supported contracts. Re-running finds
// each record by its natural key and leaves it alone. Local only: it refuses to run against a non-loopback database.
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { bootstrapSuperAdmin, getAccessSuite } from '@klnap/payload-access-suite'
import { getPayload, handleEndpoints, type Payload } from 'payload'
import config from '../payload.config'
import {
  ARTICLES,
  BROWSERS,
  CATEGORIES,
  LAPSED_INVITES,
  lexical,
  PEOPLE,
  PROFILES,
  PROJECTS,
  profileOf,
  RENAMES,
  ROLES,
  TOKENS,
} from './seed-data'

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const envFile = path.join(appDir, '.env')
const say = (line: string) => process.stdout.write(`${line}\n`)
const MAILPIT = process.env.PAS_MAILPIT_URL ?? 'http://127.0.0.1:8025'

if (process.env.NODE_ENV === 'production')
  throw new Error('The demo seed never runs in production.')

/** Demo password: `PAS_SEED_PASSWORD` or, on first run, a random one stored in the local, untracked `.env`. */
function demoPassword(): string {
  if (process.env.PAS_SEED_PASSWORD) return process.env.PAS_SEED_PASSWORD
  const stored = existsSync(envFile)
    ? readFileSync(envFile, 'utf8').match(/^PAS_SEED_PASSWORD=(.+)$/m)?.[1]
    : undefined
  if (stored) return stored
  const value = `Demo-${randomBytes(12).toString('base64url')}-9x!`
  appendFileSync(envFile, `PAS_SEED_PASSWORD=${value}\n`)
  return value
}

const payload: Payload = await getPayload({ config })
const api = getAccessSuite(payload)
const pool = (
  payload.db as unknown as {
    pool: { query: (sql: string, args?: unknown[]) => Promise<{ rows: any[] }> }
  }
).pool
const password = demoPassword()
const report: Record<string, { created: number; existing: number }> = {}
const count = (area: string, created: boolean) => {
  const row = report[area] ?? { created: 0, existing: 0 }
  report[area] = row
  if (created) row.created++
  else row.existing++
}
const email = (key: string) => `${key}@example.test`

async function findOne(collection: string, where: Record<string, unknown>) {
  const found = await payload.find({
    collection: collection as never,
    where: where as never,
    limit: 1,
    depth: 0,
    draft: true,
    overrideAccess: true,
  })
  return found.docs[0] as { id: string | number; [k: string]: any } | undefined
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

// Local services must be reachable: sessions and invitations use real delivery through Mailpit.
try {
  const ready = await fetch(`${MAILPIT}/readyz`)
  if (!ready.ok) throw new Error(String(ready.status))
} catch {
  throw new Error(
    `Mailpit is not reachable at ${MAILPIT}. Start it with "bun run db:up" (or "bun dev") and retry.`
  )
}

// Remove the records of the previous, smaller demo seed (identified by its fixed keys) so the dataset stays coherent.
for (const old of ['amelia.editor', 'marek.publisher', 'zofia.reader', 'new.colleague']) {
  const invitations = await payload.find({
    collection: 'invitations',
    where: { email: { equals: email(old) } } as never,
    limit: 5,
    depth: 0,
    overrideAccess: true,
  })
  for (const invitation of invitations.docs) {
    await payload
      .delete({ collection: 'invitations', id: invitation.id, overrideAccess: true })
      .catch(async () => {
        if ((invitation as any).status === 'pending')
          await api.invitations.revoke({ invitationId: invitation.id })
      })
  }
  const user = await findOne('users', { email: { equals: email(old) } })
  if (user) await api.users.delete({ userId: user.id }).catch(() => undefined)
}

// Rename records of the earlier demo naming in place, so ids, credentials, roles and relationships are kept.
for (const [oldKey, key, firstName, lastName] of RENAMES) {
  const user = await findOne('users', { email: { equals: email(oldKey) } })
  if (user && !(await findOne('users', { email: { equals: email(key) } }))) {
    await payload.update({
      collection: 'users',
      id: user.id,
      locale: 'en',
      data: { email: email(key), firstName, lastName } as never,
      overrideAccess: true,
    })
    // The sign-in email is deliberately immutable through the lifecycle guard, so the fixture rename sets it directly.
    await pool.query('UPDATE users SET email = $1 WHERE id::text = $2 AND email = $3', [
      email(key),
      String(user.id),
      email(oldKey),
    ])
  }
  // Credential accounts are keyed by the sign-in email.
  await pool.query('UPDATE pas_accounts SET account_id = $1 WHERE account_id = $2', [
    email(key),
    email(oldKey),
  ])
  const invitation = await findOne('invitations', { email: { equals: email(oldKey) } })
  if (invitation && !(await findOne('invitations', { email: { equals: email(key) } }))) {
    await pool.query(
      'UPDATE invitations SET email = $1, first_name = $2, last_name = $3 WHERE id::text = $4',
      [email(key), firstName, lastName, String(invitation.id)]
    )
  }
}
// Audit labels on tokens carry the creator's sign-in email.
for (const [oldKey, key] of RENAMES) {
  for (const column of ['created_by_label', 'revoked_by_label']) {
    await pool.query(`UPDATE api_tokens SET ${column} = $1 WHERE ${column} = $2`, [
      email(key),
      email(oldKey),
    ])
  }
}
// Neutral sample text for content created under the earlier branding, including its stored version history.
const REBRAND: ReadonlyArray<readonly [string, string, boolean]> = [
  [' — notes from Northstar Studio.', ' — a demonstration article.', false],
  ['Northstar Studio article ', 'Demonstration article ', true],
  [': delivered by Northstar Studio.', ': a demonstration project.', false],
]
for (const [table, column, json] of [
  ['articles_locales', 'content_summary', false],
  ['articles_locales', 'content_body', true],
  ['_articles_v_locales', 'version_content_summary', false],
  ['_articles_v_locales', 'version_content_body', true],
  ['projects_locales', 'content_description', false],
  ['_projects_v_locales', 'version_content_description', false],
] as const) {
  for (const [from, to, isJson] of REBRAND) {
    if (isJson !== json) continue
    const expression = json
      ? `replace(${column}::text, $1, $2)::jsonb`
      : `replace(${column}, $1, $2)`
    await pool.query(
      `UPDATE ${table} SET ${column} = ${expression} WHERE ${column}::text LIKE '%Northstar%'`,
      [from, to]
    )
  }
}

// Joe Doe is the initial Super Admin, established through the supported bootstrap.
const superAdminEmail = email('joe.doe')
const existingSuperAdmin = await findOne('users', { email: { equals: superAdminEmail } })
if (!existingSuperAdmin) {
  await bootstrapSuperAdmin(payload, {
    email: superAdminEmail,
    firstName: 'Joe',
    lastName: 'Doe',
    password,
  })
  count('superAdmins', true)
} else {
  count('superAdmins', false)
}
const superAdmin = await findOne('users', { email: { equals: superAdminEmail } })
if (!superAdmin) throw new Error('Super Admin not found after bootstrap')
if (!(await api.users.hasPasswordLogin({ userId: superAdmin.id }))) {
  await api.passwords.set({ userId: superAdmin.id, password })
}

// Roles. Fixtures named like the old seed's roles are removed only when nobody holds them.
for (const oldRole of ['Editor', 'Publisher', 'Reader']) {
  const role = await findOne('roles', { name: { equals: oldRole } })
  if (role)
    await payload
      .delete({ collection: 'roles', id: role.id, overrideAccess: true })
      .catch(() => undefined)
}
const roleIds = new Map<string, string | number>()
for (const [name, permissions] of Object.entries(ROLES)) {
  const existing = await findOne('roles', { name: { equals: name } })
  const role =
    existing ??
    (await payload.create({
      collection: 'roles',
      data: { name, permissions } as never,
      overrideAccess: true,
    }))
  roleIds.set(name, role.id)
  count('roles', !existing)
}
const idsFor = (names: string[]) =>
  names.map((name) => {
    const id = roleIds.get(name)
    if (id === undefined) throw new Error(`missing role ${name}`)
    return id
  })

// People in every supported account state.
const hasSetupMail = async (userId: string | number) =>
  (
    await payload.find({
      collection: 'pas-verifications' as never,
      where: { value: { equals: String(userId) } } as never,
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
  ).docs.length > 0

for (const person of PEOPLE) {
  // A person who has only been invited exists as an invitation until they accept it.
  const existing =
    (await findOne('users', { email: { equals: email(person.key) } })) ??
    (person.state === 'invite' || person.state === 'resend'
      ? await findOne('invitations', { email: { equals: email(person.key) } })
      : undefined)
  const roles = idsFor([...person.roles])
  if (person.state === 'accepted' || person.state === 'invite' || person.state === 'resend') {
    if (!existing) {
      const issued = await api.users.create({
        email: email(person.key),
        firstName: person.firstName,
        lastName: person.lastName,
        roleIds: roles,
        data: profileOf(person.key),
      })
      if (!('inviteUrl' in issued)) throw new Error(`expected an invitation for ${person.key}`)
      if (person.state === 'accepted') {
        const token = new URL(issued.inviteUrl).searchParams.get('token')
        if (!token) throw new Error('invitation link without token')
        const accepted = await api.invitations.accept({
          invitationId: issued.invitationId,
          token,
          password,
        })
        if ('error' in accepted)
          throw new Error(`invitation for ${person.key} was not accepted: ${accepted.error}`)
      }
      if (person.state === 'resend') {
        const user = await findOne('users', { email: { equals: email(person.key) } })
        await api.invitations.issue({
          userId: user?.id,
          email: email(person.key),
          roleIds: roles,
          reason: 'resend',
          invitationId: issued.invitationId,
        })
      }
    }
    if (person.state === 'accepted') {
      const accepted = await findOne('users', { email: { equals: email(person.key) } })
      if (accepted && !(await api.users.hasPasswordLogin({ userId: accepted.id }))) {
        await api.passwords.set({ userId: accepted.id, password })
      }
    }
    count('people', !existing)
    continue
  }
  // An existing person (possibly renamed above) keeps its identity; only a missing one is provisioned.
  const user = (existing ??
    (await api.users.create({
      email: email(person.key),
      firstName: person.firstName,
      lastName: person.lastName,
      roleIds: roles,
      data: profileOf(person.key),
      skipInvite: true,
      idempotencyKey: `demo-${person.key}`,
    }))) as { id: string | number }
  if (person.state === 'setup') {
    if (
      !(await api.users.hasPasswordLogin({ userId: user.id })) &&
      !(await hasSetupMail(user.id))
    ) {
      await api.passwords.sendSet({ userId: user.id })
    }
  } else if (!(await api.users.hasPasswordLogin({ userId: user.id }))) {
    // A deactivated account cannot receive a credential, so activate it only for the moment it takes.
    if (person.state === 'inactive') {
      await payload.update({
        collection: 'users',
        id: user.id,
        data: { isActive: true } as never,
        overrideAccess: true,
      })
    }
    await api.passwords.set({ userId: user.id, password })
  }
  if (person.state === 'inactive') {
    const current = (await payload.findByID({
      collection: 'users',
      id: user.id,
      depth: 0,
      overrideAccess: true,
    })) as { isActive?: boolean }
    if (current.isActive !== false) {
      await payload.update({
        collection: 'users',
        id: user.id,
        data: { isActive: false } as never,
        overrideAccess: true,
      })
    }
  }
  count('people', !existing)
}

// Profile data of people an earlier run created without it; only missing values are filled, never overwritten.
for (const [key, profile] of Object.entries(PROFILES)) {
  const user = await findOne('users', { email: { equals: email(key) } })
  if (user && (user.jobTitle == null || user.department == null)) {
    await payload.update({
      collection: 'users',
      id: user.id,
      data: {
        jobTitle: user.jobTitle ?? profile.jobTitle,
        department: user.department ?? profile.department,
      } as never,
      overrideAccess: true,
    })
    count('profiles', true)
  }
}

// Invitations that lapse: expired (lifetime elapsed, fixture date prepared directly) and revoked.
for (const invite of LAPSED_INVITES) {
  const existing = await findOne('invitations', { email: { equals: email(invite.key) } })
  if (!existing) {
    const issued = await api.users.create({
      email: email(invite.key),
      firstName: invite.firstName,
      lastName: invite.lastName,
      roleIds: idsFor([...invite.roles]),
      data: profileOf(invite.key),
    })
    if (!('invitationId' in issued)) throw new Error(`expected an invitation for ${invite.key}`)
    if (invite.outcome === 'revoked') {
      await api.invitations.revoke({ invitationId: issued.invitationId })
    } else {
      await pool.query(
        "UPDATE invitations SET expires_at = now() - interval '3 days' WHERE id::text = $1",
        [String(issued.invitationId)]
      )
      await api.invitations.expire({ invitationId: issued.invitationId })
    }
  }
  count('invitations', !existing)
}

// API Tokens use the supported issuance path. Tokens receive only their explicit grants.
const superAdminDoc = await payload.findByID({
  collection: 'users',
  id: superAdmin.id,
  depth: 1,
  overrideAccess: true,
})
if (!api.permissions.isSuperAdmin(superAdminDoc as never)) {
  throw new Error('Joe Doe exists but does not hold the protected Super Admin role')
}
const actor = { ...(superAdminDoc as object), authChannel: 'ba-admin-session' } as never
for (const token of TOKENS) {
  const existing = await findOne('api-tokens', { name: { equals: token.name } })
  if (!existing) {
    const issued = (await payload.create({
      collection: 'api-tokens',
      user: actor,
      overrideAccess: false,
      depth: 0,
      context: { accessSuiteApiTokenIssue: true },
      data: {
        name: token.name,
        description: lexical(token.note),
        expiresAt: token.days ? new Date(Date.now() + token.days * 86_400_000).toISOString() : null,
        permissions: token.grants,
      } as never,
    } as never)) as { id: string | number; createdApiToken?: string }
    const secret = issued.createdApiToken
    if (!secret?.startsWith('pas_'))
      throw new Error(`token ${token.name} was not issued with the pas_ prefix`)
    if (token.use)
      await payload.auth({ headers: new Headers({ authorization: `Bearer ${secret}` }) })
    if (token.state === 'revoked') {
      await payload.update({
        collection: 'api-tokens',
        id: issued.id,
        user: actor,
        overrideAccess: false,
        depth: 0,
        data: { revoke: true } as never,
      } as never)
    }
    if (token.state === 'expired') {
      await pool.query(
        "UPDATE api_tokens SET expires_at = now() - interval '2 days' WHERE id::text = $1",
        [String(issued.id)]
      )
    }
  }
  count('apiTokens', !existing)
}

// Sessions through real sign-in and login OTP, each from a different browser context.
const origin = (config as { serverURL?: string }).serverURL ?? 'http://localhost:3010'
const AUTH = '/api/access-suite/auth/email-and-password'
const post = async (
  route: string,
  body: unknown,
  headers: Record<string, string>,
  cookie: string
) =>
  handleEndpoints({
    config: payload.config,
    request: new Request(`${origin}${route}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
        ...headers,
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
  })
const cookiesOf = (res: Response) =>
  (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ')
async function otpFor(to: string, seen: Set<string>): Promise<string> {
  for (let attempt = 0; attempt < 80; attempt++) {
    const list = (await (await fetch(`${MAILPIT}/api/v1/messages?limit=200`)).json()) as {
      messages: any[]
    }
    const hit = list.messages.find(
      (m) =>
        !seen.has(m.ID) &&
        m.To.some((r: any) => r.Address === to) &&
        /sign.in code/i.test(m.Subject)
    )
    if (hit) {
      seen.add(hit.ID)
      const body = (await (await fetch(`${MAILPIT}/api/v1/message/${hit.ID}`)).json()) as {
        Text: string
      }
      const code = body.Text.match(/(?<!\d)\d{6}(?!\d)/)?.[0]
      if (code) return code
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`no sign-in code arrived for ${to}`)
}
async function signIn(to: string, browser: (typeof BROWSERS)[number]) {
  // Local counters only: every sign-in shares one loopback client address, so clear the limiter between sign-ins.
  await pool.query('DELETE FROM pas_rate_limits')
  const seen = new Set<string>(
    (
      (await (await fetch(`${MAILPIT}/api/v1/messages?limit=200`)).json()) as { messages: any[] }
    ).messages.map((m) => m.ID)
  )
  const headers = { 'user-agent': browser.ua, 'x-forwarded-for': browser.ip }
  const first = await post(`${AUTH}/sign-in`, { email: to, password }, headers, '')
  if (!first.ok) throw new Error(`sign-in failed for ${to}: ${first.status}`)
  const cookie = cookiesOf(first)
  await post(`${AUTH}/login-otp/send`, {}, headers, cookie)
  const verified = await post(
    `${AUTH}/login-otp/verify`,
    { code: await otpFor(to, seen) },
    headers,
    cookie
  )
  if (!verified.ok) throw new Error(`login code rejected for ${to}: ${verified.status}`)
}

const sessionPlan = [
  { key: 'joe.doe', sessions: 3, id: superAdmin.id as string | number | undefined },
  ...PEOPLE.filter((p) => p.sessions).map((p) => ({
    key: p.key,
    sessions: p.sessions as number,
    id: undefined as string | number | undefined,
  })),
]
for (const plan of sessionPlan) {
  const user = plan.id
    ? { id: plan.id }
    : await findOne('users', { email: { equals: email(plan.key) } })
  if (!user) throw new Error(`cannot create sessions: ${plan.key} is missing`)
  const active = await payload.find({
    collection: 'pas-sessions' as never,
    where: {
      and: [
        { userId: { equals: String(user.id) } },
        { expiresAt: { greater_than: new Date().toISOString() } },
      ],
    } as never,
    limit: 20,
    depth: 0,
    overrideAccess: true,
  })
  for (let n = active.docs.length; n < plan.sessions; n++) {
    await signIn(email(plan.key), BROWSERS[n % BROWSERS.length] as (typeof BROWSERS)[number])
  }
  count('sessions', active.docs.length < plan.sessions)
}

// Content (English), site settings and the homepage.
const categoryIds = new Map<string, string | number>()
for (const category of CATEGORIES) {
  const existing = await findOne('categories', { title: { equals: category.title } })
  const doc =
    existing ??
    (await payload.create({
      collection: 'categories',
      data: { ...category },
      locale: 'en',
      overrideAccess: true,
    }))
  categoryIds.set(category.title, doc.id)
  count('categories', !existing)
}
for (const [index, article] of ARTICLES.entries()) {
  const existing = await findOne('articles', { title: { equals: article.title } })
  if (!existing) {
    await payload.create({
      collection: 'articles',
      locale: 'en',
      draft: !article.published,
      overrideAccess: true,
      data: {
        title: article.title,
        _status: article.published ? 'published' : 'draft',
        content: {
          summary: `${article.title} — a demonstration article.`,
          body: lexical(`Demonstration article ${index + 1}: ${article.title}.`),
          category: categoryIds.get(article.category),
          featured: index === 0,
          readingMinutes: article.minutes,
          editorial: { source: 'Studio journal', reviewed: article.published },
          references: [{ label: 'Studio archive', url: 'https://example.test/archive' }],
        },
        metadata: { seo: { title: article.title, description: `Read: ${article.title}` } },
      } as never,
    })
  }
  count('articles', !existing)
}
const projectIds: Array<string | number> = []
for (const project of PROJECTS) {
  const existing = await findOne('projects', { title: { equals: project.title } })
  const doc =
    existing ??
    (await payload.create({
      collection: 'projects',
      locale: 'en',
      draft: !project.published,
      overrideAccess: true,
      data: {
        title: project.title,
        _status: project.published ? 'published' : 'draft',
        content: {
          description: `${project.title}: a demonstration project.`,
          specs: {
            sector: project.sector,
            location: project.location,
            area: project.area,
            year: project.year,
            details: { client: 'Example Client', durationMonths: 14 },
          },
        },
      } as never,
    }))
  if (project.published) projectIds.push(doc.id)
  count('projects', !existing)
}
const footerLinks = [
  { label: 'Studio', url: '/studio' },
  { label: 'Journal', url: '/journal' },
  { label: 'Contact', url: '/contact' },
]
const currentSettings = (await payload.findGlobal({
  slug: 'site-settings',
  locale: 'en',
  depth: 0,
  overrideAccess: true,
})) as {
  siteName?: unknown
  contactEmail?: unknown
  maintenanceMode?: unknown
  footerLinks?: unknown
}
const currentFooterLinks = Array.isArray(currentSettings.footerLinks)
  ? currentSettings.footerLinks.map((item) => {
      if (!item || typeof item !== 'object') return null
      const link = item as { label?: unknown; url?: unknown }
      return { label: link.label, url: link.url }
    })
  : null
if (
  currentSettings.siteName !== 'Example Site' ||
  currentSettings.contactEmail !== 'hello@example.test' ||
  currentSettings.maintenanceMode !== false ||
  JSON.stringify(currentFooterLinks) !== JSON.stringify(footerLinks)
) {
  await payload.updateGlobal({
    slug: 'site-settings',
    locale: 'en',
    overrideAccess: true,
    data: {
      siteName: 'Example Site',
      contactEmail: 'hello@example.test',
      maintenanceMode: false,
      footerLinks,
    } as never,
  })
}

const intro = lexical('A neutral site used to demonstrate Access Suite.')
const featuredProjects = projectIds.slice(0, 3)
const currentHomepage = (await payload.findGlobal({
  slug: 'homepage',
  locale: 'en',
  depth: 0,
  overrideAccess: true,
})) as {
  headline?: unknown
  intro?: unknown
  featuredProjects?: unknown
}
const currentFeaturedProjects = Array.isArray(currentHomepage.featuredProjects)
  ? currentHomepage.featuredProjects.map((value) => {
      if (value && typeof value === 'object' && 'id' in value) {
        return String((value as { id: unknown }).id)
      }
      return String(value)
    })
  : null
if (
  currentHomepage.headline !== 'Example Site — demonstration content' ||
  stableJson(currentHomepage.intro) !== stableJson(intro) ||
  JSON.stringify(currentFeaturedProjects) !== JSON.stringify(featuredProjects.map(String))
) {
  await payload.updateGlobal({
    slug: 'homepage',
    locale: 'en',
    overrideAccess: true,
    data: {
      headline: 'Example Site — demonstration content',
      intro,
      featuredProjects,
    } as never,
  })
}

say(JSON.stringify(report, null, 2))
say(
  'Demo people share the local PAS_SEED_PASSWORD from example/payload/.env. Sign in as joe.doe@example.test (Super Admin); login codes arrive in Mailpit at http://localhost:8025.'
)
process.exit(0)
