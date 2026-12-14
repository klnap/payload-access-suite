import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { mkdir, writeFile } from 'node:fs/promises'
import { loadavg } from 'node:os'
import { resolve } from 'node:path'
import { getAccessSuite } from '@klnap/payload-access-suite'
import { Pool } from 'pg'
import { BA_ADMIN_SESSION_CHANNEL } from '../../src/better-auth/security/admin-session'
import { extractPool } from '../../src/database/postgres/pg-host'
import { createApiToken } from '../../src/modules/api-tokens/domain/api-token'
import { bootstrapSuperAdmin } from '../../src/modules/bootstrap/services/bootstrap-super-admin'
import { getAccessSuiteHandler } from '../../src/payload/context/access-suite-surface'
import { getRegisteredHost } from '../../src/payload/context/host-registry'
import { ACCESS_SUITE_AUTH_ROUTES } from '../../src/shared/paths/auth-routes'
import type { RbacIntHandle } from '../helpers/rbac-int-payload'
import { createEditorRole, createRbacIntPayload, PAS_INT_SECRET } from '../helpers/rbac-int-payload'

type Mail = { to: string; text?: string; html?: string }
type Sample = {
  latencyMs: number
  queryCalls: number
  sqlStatements: number
  waitingConnections: number
  sqlPatterns: Record<string, number>
}
type Measure = {
  name: string
  samples: Sample[]
  minMs: number
  p50Ms: number
  p95Ms: number
  p99Ms: number | null
  maxMs: number
  throughputPerSecond: number
  maxWaitingConnections: number
  sqlPatterns: Record<string, number>
  postgresExecution: {
    calls: number
    totalMs: number
    statements: Array<{
      calls: number
      totalMs: number
      meanMs: number
      minMs: number
      maxMs: number
      fingerprint: string
    }>
  } | null
}

const databaseUrl = process.env.PAS_BENCH_DATABASE_URL
const iterations = Number(process.env.PAS_BENCH_ITERATIONS ?? 20)
const otpUsers = Number(process.env.PAS_BENCH_OTP_USERS ?? 5)
if (!Number.isSafeInteger(iterations) || iterations < 5 || iterations > 5_000) {
  throw new Error('PAS_BENCH_ITERATIONS must be an integer from 5 to 5000')
}
if (!Number.isSafeInteger(otpUsers) || otpUsers < 3 || otpUsers > 10) {
  throw new Error('PAS_BENCH_OTP_USERS must be an integer from 3 to 10')
}
const password = 'Synthetic-Access Suite-benchmark-Only-42!'
const origin = 'http://rbac-int.test'
const cookie = (response: Response, name: string) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith(`${name}=`))
    ?.split(';', 1)[0] ?? null

function requireDisposableLocalDatabase(value: string | undefined): URL {
  if (!value)
    throw new Error('Set PAS_BENCH_DATABASE_URL to a disposable local PostgreSQL database')
  const url = new URL(value)
  const database = url.pathname.slice(1)
  const socketHost = url.searchParams.get('host')
  if (
    !database.startsWith('pas_bench_') ||
    !(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || socketHost?.startsWith('/'))
  ) {
    throw new Error('Benchmark database must be local and named pas_bench_*')
  }
  return url
}

function percentile(samples: number[], p: number): number {
  const ordered = [...samples].sort((a, b) => a - b)
  return ordered[Math.min(ordered.length - 1, Math.ceil(ordered.length * p) - 1)] ?? 0
}

function safeSqlFingerprint(sql: string): string {
  return sql
    .replace(/'(?:''|[^'])*'/g, "'?'")
    .replace(/\$\d+/g, '$?')
    .replace(/\b\d+\b/g, '?')
    .replace(/\s+/g, ' ')
    .trim()
}

describe.skipIf(!databaseUrl)('disposable PostgreSQL performance harness', () => {
  let handle: RbacIntHandle
  let baseUrl: URL
  let generatedDatabase: string | undefined
  const mails: Mail[] = []
  let statementCounter:
    | { count: number; sqlStatements: number; sqlPatterns: Map<string, number> }
    | undefined
  const patchedClientQueries: Array<{
    prototype: { query: (...args: unknown[]) => unknown }
    original: (...args: unknown[]) => unknown
  }> = []
  const measures: Measure[] = []
  let postgresStatsEnabled = false

  beforeAll(async () => {
    baseUrl = requireDisposableLocalDatabase(databaseUrl)
    process.env.PAS_TEST_DATABASE_URL = baseUrl.toString()
    const previousDatabaseUrl = process.env.DATABASE_URL
    try {
      handle = await createRbacIntPayload({ apiTokens: true, otp: true })
    } finally {
      const generatedUrl = process.env.DATABASE_URL
      if (generatedUrl && generatedUrl !== previousDatabaseUrl) {
        const candidateDatabase = new URL(generatedUrl).pathname.slice(1)
        if (/^pas_int_[0-9a-f]{12}$/.test(candidateDatabase)) {
          generatedDatabase = candidateDatabase
        }
      }
    }
    if (!/^pas_int_[0-9a-f]{12}$/.test(generatedDatabase)) {
      throw new Error('Refusing to benchmark or clean up an unexpected generated database')
    }
    handle.payload.sendEmail = (async (message: Mail) => {
      mails.push({ to: String(message.to), text: message.text, html: message.html })
    }) as typeof handle.payload.sendEmail

    const host = getRegisteredHost(handle.payload) as ReturnType<typeof getRegisteredHost> & {
      lockPool?: unknown
    }
    for (const candidate of [extractPool(handle.payload), host.lockPool]) {
      if (!candidate || typeof candidate !== 'object') continue
      const clientConstructor = (candidate as { Client?: { prototype?: unknown } }).Client
      const prototype = clientConstructor?.prototype as
        | { query: (...args: unknown[]) => unknown }
        | undefined
      if (!prototype || patchedClientQueries.some((entry) => entry.prototype === prototype)) {
        continue
      }

      const original = prototype.query
      patchedClientQueries.push({ prototype, original })
      prototype.query = function (this: unknown, ...args: unknown[]) {
        if (statementCounter) {
          statementCounter.count += 1
          const first = args[0]
          const sql =
            typeof first === 'string'
              ? first
              : typeof first === 'object' && first !== null && 'text' in first
                ? String(first.text)
                : ''
          if (sql.trim()) {
            const fingerprint = safeSqlFingerprint(sql)
            statementCounter.sqlStatements += fingerprint
              .split(';')
              .filter((statement) => statement.trim()).length
            statementCounter.sqlPatterns.set(
              fingerprint,
              (statementCounter.sqlPatterns.get(fingerprint) ?? 0) + 1
            )
          }
        }
        return Reflect.apply(original, this, args)
      }
    }
    if (patchedClientQueries.length === 0) {
      throw new Error('Could not instrument PostgreSQL clients for SQL statement counting')
    }
    if (process.env.PAS_BENCH_PG_STATS === '1') {
      await extractPool(handle.payload).query('CREATE EXTENSION IF NOT EXISTS pg_stat_statements')
      postgresStatsEnabled = true
    }
  }, 120_000)

  afterAll(async () => {
    for (const { prototype, original } of patchedClientQueries) {
      prototype.query = original
    }
    try {
      await handle?.destroy()
    } finally {
      if (generatedDatabase) {
        const admin = new Pool({ connectionString: baseUrl.toString() })
        try {
          await admin.query(
            'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
            [generatedDatabase]
          )
          await admin.query(`DROP DATABASE "${generatedDatabase}"`)
        } finally {
          await admin.end()
        }
      }
    }
  }, 30_000)

  it('records authentication, OTP, session, RBAC, API Token and SQL samples', async () => {
    expect(handle).toBeDefined()
    const payload = handle.payload
    const pool = extractPool(payload)
    const observedPool = pool as typeof pool &
      Pick<Pool, 'idleCount' | 'totalCount' | 'waitingCount'>
    const cpuStart = process.cpuUsage()
    const memoryStart = process.memoryUsage()
    const superAdmin = await bootstrapSuperAdmin(payload, {
      email: 'superAdmin@payload-access-suite-benchmark.test',
      password,
      firstName: 'Synthetic',
      lastName: 'Benchmark Super Admin',
    })
    const roleIds = [
      await createEditorRole(payload, {
        articles: { read: true, create: true, update: true },
      }),
      await createEditorRole(payload, {
        articles: { read: true, create: true, update: true },
      }),
    ]
    const article = await payload.create({
      collection: 'articles',
      data: { title: 'Benchmark fixture' },
      overrideAccess: true,
    })
    const createdUsers: Array<{ id: string; email: string }> = []
    for (let index = 0; index < otpUsers; index += 1) {
      const email = `otp-${index}@payload-access-suite-benchmark.test`
      const invitation = await getAccessSuite(payload).users.create({
        email,
        firstName: 'Synthetic',
        lastName: `OTP User ${index}`,
        roleIds,
      })
      if (!('inviteUrl' in invitation)) {
        throw new Error('Expected createSharedUser to issue an invitation for the benchmark user')
      }
      const token = new URL(invitation.inviteUrl).searchParams.get('token')
      if (!token) throw new Error('Synthetic invitation did not contain its acceptance token')
      await getAccessSuite(payload).invitations.accept({
        invitationId: invitation.invitationId,
        token,
        password,
      })
      const provisionedUser = await payload.find({
        collection: 'users',
        where: { email: { equals: email } },
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })
      const userId = provisionedUser.docs[0]?.id
      if (userId === undefined) throw new Error('Accepted invitation did not create its user')
      createdUsers.push({ id: String(userId), email })
    }

    const authCalls = async (path: string, body: unknown, challenge?: string, ip?: string) => {
      const headers = new Headers({ origin, 'content-type': 'application/json' })
      if (challenge) headers.set('cookie', challenge)
      if (ip) headers.set('x-forwarded-for', ip)
      return getAccessSuiteHandler(payload)(
        new Request(`${origin}/api/access-suite/auth${path}`, {
          method: path === '/get-session' ? 'GET' : 'POST',
          headers,
          body: path === '/get-session' ? undefined : JSON.stringify(body),
        })
      )
    }
    const measureAuthentication = async (operation: () => Promise<Response>) => {
      statementCounter = { count: 0, sqlStatements: 0, sqlPatterns: new Map() }
      const start = performance.now()
      try {
        const response = await operation()
        return {
          response,
          sample: {
            latencyMs: performance.now() - start,
            queryCalls: statementCounter.count,
            sqlStatements: statementCounter.sqlStatements,
            waitingConnections: observedPool.waitingCount,
            sqlPatterns: Object.fromEntries(statementCounter.sqlPatterns),
          },
        }
      } finally {
        statementCounter = undefined
      }
    }
    const rawMeasures: Record<string, Sample[]> = {
      passwordAuthentication: [],
      otpIssuance: [],
      otpVerification: [],
    }
    let sessionCookie: string | null = null
    for (const [index, user] of createdUsers.entries()) {
      const passwordResult = await measureAuthentication(() =>
        authCalls(
          '/sign-in/email',
          { email: user.email, password },
          undefined,
          `198.51.100.${index + 1}`
        )
      )
      const passwordResponse = passwordResult.response
      const passwordBody = (await passwordResponse.json()) as { twoFactorRedirect?: boolean }
      if (passwordResponse.status !== 200 || passwordBody.twoFactorRedirect !== true) {
        throw new Error('Expected the password step to establish an OTP challenge')
      }
      const challenge = cookie(passwordResponse, 'two_factor')
      if (!challenge) throw new Error('Password step did not set the OTP challenge cookie')
      rawMeasures.passwordAuthentication!.push(passwordResult.sample)

      const issueResult = await measureAuthentication(() =>
        authCalls(
          ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send,
          {},
          challenge,
          `198.51.100.${index + 1}`
        )
      )
      const issue = issueResult.response
      if (issue.status !== 200) throw new Error(`OTP issuance failed with ${issue.status}`)
      const mail = [...mails].reverse().find((entry) => entry.to === user.email)
      const code = `${mail?.text ?? ''}\n${mail?.html ?? ''}`.match(/(?<!\d)(\d{6})(?!\d)/)?.[1]
      if (!code) throw new Error('Synthetic mail adapter did not capture an OTP')
      rawMeasures.otpIssuance!.push(issueResult.sample)

      const verifyResult = await measureAuthentication(() =>
        authCalls(
          ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.verify,
          { code },
          challenge,
          `198.51.100.${index + 1}`
        )
      )
      const verify = verifyResult.response
      if (verify.status !== 200) throw new Error(`OTP verification failed with ${verify.status}`)
      rawMeasures.otpVerification!.push(verifyResult.sample)
      if (index === 0) sessionCookie = cookie(verify, 'session_token')
    }
    if (!sessionCookie) throw new Error('OTP verification did not establish a session')
    const coldGetSession = await measureAuthentication(() =>
      authCalls('/get-session', {}, sessionCookie ?? undefined)
    )
    const coldSessionBody = (await coldGetSession.response.json()) as { session?: unknown }
    if (!coldSessionBody.session)
      throw new Error('Better Auth /get-session rejected a fresh session')

    const editorUser = await payload.findByID({
      collection: 'users',
      id: createdUsers[0]!.id,
      depth: 1,
      overrideAccess: true,
    })
    const user = { ...editorUser, authChannel: BA_ADMIN_SESSION_CHANNEL } as never
    const token = createApiToken(PAS_INT_SECRET)
    await payload.db.create({
      collection: 'api-tokens',
      data: {
        name: 'synthetic benchmark token',
        tokenDigest: token.digest,
        permissions: { collections: { articles: { read: true } }, globals: {}, register: {} },
        createdBy: superAdmin.userId,
        createdByLabel: 'synthetic-superAdmin@payload-access-suite-benchmark.test',
        revokedAt: null,
        revokedByLabel: null,
        expiresAt: null,
        lastUsedAt: null,
      },
    })

    const benchmark = async (
      name: string,
      count: number,
      operation: (index: number) => Promise<unknown>,
      operationsPerSample = 1
    ) => {
      for (let warmup = 0; warmup < 3; warmup += 1) await operation(warmup)
      if (postgresStatsEnabled) await pool.query('SELECT pg_stat_statements_reset()')
      const samples: Sample[] = []
      let maxWaiting = 0
      const sqlPatterns = new Map<string, number>()
      for (let index = 0; index < count; index += 1) {
        statementCounter = { count: 0, sqlStatements: 0, sqlPatterns: new Map() }
        const timer = setInterval(() => {
          maxWaiting = Math.max(maxWaiting, observedPool.waitingCount)
        }, 1)
        const start = performance.now()
        try {
          await operation(index)
          const latencyMs = performance.now() - start
          samples.push({
            latencyMs,
            queryCalls: statementCounter.count,
            sqlStatements: statementCounter.sqlStatements,
            waitingConnections: observedPool.waitingCount,
            sqlPatterns: Object.fromEntries(statementCounter.sqlPatterns),
          })
          for (const [fingerprint, calls] of statementCounter.sqlPatterns) {
            sqlPatterns.set(fingerprint, (sqlPatterns.get(fingerprint) ?? 0) + calls)
          }
        } finally {
          clearInterval(timer)
          statementCounter = undefined
        }
      }
      const latencies = samples.map((sample) => sample.latencyMs)
      let postgresExecution: Measure['postgresExecution'] = null
      if (postgresStatsEnabled) {
        const { rows } = await pool.query<{
          calls: string
          total_exec_time: string
          mean_exec_time: string
          min_exec_time: string
          max_exec_time: string
          query: string
        }>(`
          SELECT calls, total_exec_time, mean_exec_time, min_exec_time, max_exec_time, query
          FROM pg_stat_statements
          WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
            AND query NOT LIKE '%pg_stat_statements%'
          ORDER BY total_exec_time DESC
        `)
        postgresExecution = {
          calls: rows.reduce((sum, row) => sum + Number(row.calls), 0),
          totalMs: rows.reduce((sum, row) => sum + Number(row.total_exec_time), 0),
          statements: rows.map((row) => ({
            calls: Number(row.calls),
            totalMs: Number(row.total_exec_time),
            meanMs: Number(row.mean_exec_time),
            minMs: Number(row.min_exec_time),
            maxMs: Number(row.max_exec_time),
            fingerprint: safeSqlFingerprint(row.query),
          })),
        }
      }
      measures.push({
        name,
        samples,
        minMs: Math.min(...latencies),
        p50Ms: percentile(latencies, 0.5),
        p95Ms: percentile(latencies, 0.95),
        p99Ms: count >= 1_000 ? percentile(latencies, 0.99) : null,
        maxMs: Math.max(...latencies),
        throughputPerSecond:
          (operationsPerSample * 1000) /
          (latencies.reduce((sum, latency) => sum + latency, 0) / count),
        maxWaitingConnections: maxWaiting,
        sqlPatterns: Object.fromEntries(sqlPatterns),
        postgresExecution,
      })
      return maxWaiting
    }

    await benchmark('Payload session validation', iterations, async () => {
      const result = await payload.auth({ headers: new Headers({ cookie: sessionCookie! }) })
      if (!result.user) throw new Error('Session validation failed during benchmark')
    })
    await benchmark('Better Auth HTTP /get-session', iterations, async () => {
      const response = await authCalls('/get-session', {}, sessionCookie ?? undefined)
      const body = (await response.json()) as { session?: unknown }
      if (!body.session) throw new Error('/get-session rejected a fresh session')
    })
    await benchmark(
      'Four concurrent Payload session validations',
      iterations,
      async () => {
        const results = await Promise.all(
          Array.from({ length: 4 }, () =>
            payload.auth({ headers: new Headers({ cookie: sessionCookie! }) })
          )
        )
        if (results.some((result) => !result.user)) {
          throw new Error('Concurrent session validation failed during benchmark')
        }
      },
      4
    )
    await benchmark('Access Suite protected collection read', iterations, async () => {
      await payload.find({
        collection: 'articles',
        where: { id: { equals: article.id } },
        user,
        overrideAccess: false,
        depth: 0,
      })
    })
    await benchmark('Access Suite protected collection write', iterations, async (index) => {
      await payload.create({
        collection: 'articles',
        data: { title: `Benchmark write ${index}-${Date.now()}` },
        user,
        overrideAccess: false,
      })
    })
    await benchmark('Independent API Token authentication', iterations, async () => {
      const result = await payload.auth({
        headers: new Headers({ authorization: `Bearer ${token.token}` }),
      })
      if (!result.user) throw new Error('API Token authentication failed during benchmark')
    })

    const databaseVersion = await pool.query('SHOW server_version')
    const report = {
      candidate: '0.1.0',
      runtime: process.version,
      bun: Bun.version,
      platform: process.platform,
      architecture: process.arch,
      loadAverage: loadavg(),
      recordedAt: new Date().toISOString(),
      iterations,
      otpUsers,
      postgres: String(databaseVersion.rows[0]?.server_version),
      counts: {
        users: otpUsers + 1,
        roles: roleIds.length + 1,
        activeApiTokens: 1,
      },
      cpuMicros: process.cpuUsage(cpuStart),
      memoryBytes: { before: memoryStart, after: process.memoryUsage() },
      pool: {
        total: observedPool.totalCount,
        idle: observedPool.idleCount,
        waiting: observedPool.waitingCount,
      },
      authSamples: rawMeasures,
      coldBetterAuthGetSession: coldGetSession.sample,
      measures,
      limitations: [
        'Workspace integration fixture, not a production-built or packed-consumer benchmark.',
        'No matched native baseline or lock-wait instrumentation; rerun interleaved before using timings for performance decisions.',
      ],
    }
    const output = process.env.PAS_BENCH_OUTPUT
    if (output) {
      const target = resolve(output)
      const evidenceRoot = resolve('.artifacts/performance')
      if (!target.startsWith(`${evidenceRoot}/`))
        throw new Error('Benchmark output must be under .artifacts/performance/')
      await mkdir(evidenceRoot, { recursive: true })
      await writeFile(target, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
    }
    console.log(JSON.stringify(report))
  }, 300_000)
})
