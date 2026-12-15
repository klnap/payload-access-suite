import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { createHash, randomBytes } from 'node:crypto'
import { getAccessSuite } from '@klnap/payload-access-suite'
import {
  createEditorRole,
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { extractPool, type PgPool } from '../../../database/postgres/pg-host'
import { getAccessSuiteHandler } from '../../../payload/context/access-suite-surface'
import { ACCESS_SUITE_AUTH_ROUTES } from '../../../shared/paths/auth-routes'
import { bootstrapSuperAdmin } from '../../bootstrap/services/bootstrap-super-admin'
import { effectiveIsSuperAdmin } from '../../rbac/access/can'

const ORIGIN = 'http://rbac-int.test'
const AUTH = `${ORIGIN}/api/access-suite/auth`
const PASSWORD = 'Cc3!cccccccccc'
const NEW_PASSWORD = 'Dd4!dddddddddd'

type SentMail = { to: string; subject: string; text?: string; html?: string }

/** Cookie `name=value` from the last `Set-Cookie` for `name`, or null when absent or expired. */
function cookieFrom(res: Response, name: string): string | null {
  let found: string | null = null
  for (const header of res.headers.getSetCookie()) {
    if (!header.startsWith(`${name}=`)) continue
    const value = header.slice(name.length + 1).split(';')[0] ?? ''
    found = value ? `${name}=${value}` : null
  }
  return found
}

function json(res: Response): Promise<Record<string, unknown>> {
  return res.json().catch(() => ({})) as Promise<Record<string, unknown>>
}

describe.skipIf(!intDatabaseConfigured)('login email OTP (Better Auth twoFactor, postgres)', () => {
  let handle: RbacIntHandle
  let pool: PgPool
  let sent: SentMail[] = []

  const call = (path: string, body: unknown, cookie?: string, clientIp?: string) => {
    const headers = new Headers({ 'content-type': 'application/json', origin: ORIGIN })
    if (cookie) headers.set('cookie', cookie)
    if (clientIp) headers.set('x-forwarded-for', clientIp)
    return getAccessSuiteHandler(handle.payload)(
      new Request(`${AUTH}${path}`, { method: 'POST', headers, body: JSON.stringify(body) })
    )
  }

  const signIn = (email: string, password: string, cookie?: string) =>
    call('/sign-in/email', { email, password }, cookie)

  const clearRateLimits = () => pool.query(`DELETE FROM pas_rate_limits`)

  /** Latest 6-digit code mailed to `to`. Mail is captured by replacing the host sendEmail. */
  function codeMailedTo(to: string): string {
    const mail = [...sent].reverse().find((m) => m.to === to)
    const body = `${mail?.text ?? ''}\n${mail?.html ?? ''}`
    const code = body.match(/(?<!\d)(\d{6})(?!\d)/)?.[1]
    if (!code) throw new Error(`no OTP mailed to ${to}`)
    return code
  }

  async function createUser(): Promise<{ email: string }> {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `otp-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = (await api.users.create({
      email,
      firstName: 'OTP',
      lastName: 'User',
      roleIds: [roleId],
    })) as { invitationId: string; inviteUrl: string }
    const url = new URL(issued.inviteUrl)
    const accepted = (await api.invitations.accept({
      invitationId: issued.invitationId,
      token: url.searchParams.get('token') ?? '',
      password: PASSWORD,
    })) as { status?: boolean }
    expect(accepted.status).toBe(true)
    // Invitation mail is not part of the OTP assertions.
    sent = []
    return { email }
  }

  /** Password step, then the UI's send-otp call. Returns the challenge cookie and the mailed code. */
  async function startChallenge(email: string, clientIp = '198.51.100.1') {
    const res = await call('/sign-in/email', { email, password: PASSWORD }, undefined, clientIp)
    expect(res.status).toBe(200)
    const body = await json(res)
    expect(body.twoFactorRedirect).toBe(true)
    const challenge = cookieFrom(res, 'two_factor')
    expect(challenge).not.toBeNull()
    const sendRes = await call(
      ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send,
      {},
      challenge ?? undefined,
      clientIp
    )
    if (sendRes.status !== 200) {
      throw new Error(`send OTP failed with ${sendRes.status}: ${await sendRes.text()}`)
    }
    expect(sendRes.status).toBe(200)
    return { challenge: challenge as string, code: codeMailedTo(email) }
  }

  const verify = (
    challenge: string,
    code: string,
    extra: Record<string, unknown> = {},
    clientIp = '198.51.100.10'
  ) =>
    call(
      ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.verify,
      { code, ...extra },
      challenge,
      clientIp
    )

  const wrongCode = (code: string) => (code === '000000' ? '111111' : '000000')

  beforeAll(async () => {
    handle = await createRbacIntPayload({ otp: true })
    pool = extractPool(handle.payload)
    handle.payload.sendEmail = (async (message: SentMail) => {
      sent.push({
        to: String(message.to),
        subject: message.subject,
        text: message.text,
        html: typeof message.html === 'string' ? message.html : undefined,
      })
    }) as unknown as typeof handle.payload.sendEmail
  })

  afterAll(async () => {
    await handle?.destroy()
  })

  beforeEach(async () => {
    await handle.reset()
    sent = []
  })

  it('password alone never yields a session: challenge first, then correct OTP yields one', async () => {
    const { email } = await createUser()
    const res = await signIn(email, PASSWORD)
    const body = await json(res)
    expect(body.twoFactorRedirect).toBe(true)
    expect(body.token).toBeUndefined()
    expect(cookieFrom(res, 'session_token')).toBeNull()
    expect(cookieFrom(res, 'two_factor')).not.toBeNull()

    const challenge = cookieFrom(res, 'two_factor') as string
    const sendOtp = await call(
      ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send,
      {},
      challenge,
      '198.51.100.41'
    )
    if (sendOtp.status !== 200) {
      throw new Error(`send OTP failed with ${sendOtp.status}: ${await sendOtp.text()}`)
    }
    expect(sendOtp.status).toBe(200)
    const code = codeMailedTo(email)

    const ok = await verify(challenge, code)
    expect(ok.status).toBe(200)
    expect(cookieFrom(ok, 'session_token')).not.toBeNull()
    const okBody = await json(ok)
    expect(typeof okBody.token).toBe('string')
  })

  it('does not let an OTP verification in flight adopt SuperAdmin authority after a grant', async () => {
    const superAdminEmail = `otp-super-admin-${randomBytes(4).toString('hex')}@rbac-int.test`
    const initial = await bootstrapSuperAdmin(handle.payload, {
      email: superAdminEmail,
      password: PASSWORD,
      firstName: 'OTP',
      lastName: 'Super Admin',
    })
    const editorRoleId = await createEditorRole(handle.payload)
    const { email: targetEmail } = await createUser()
    const preTransfer = await signIn(targetEmail, PASSWORD)
    const challenge = cookieFrom(preTransfer, 'two_factor')
    expect(challenge).not.toBeNull()
    const sentOtp = await call(
      ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send,
      {},
      challenge ?? undefined
    )
    expect(sentOtp.status).toBe(200)
    const code = codeMailedTo(targetEmail)

    let generationReadFinished!: () => void
    let resumeSessionCreation!: () => void
    const generationRead = new Promise<void>((resolve) => {
      generationReadFinished = resolve
    })
    const resume = new Promise<void>((resolve) => {
      resumeSessionCreation = resolve
    })
    const payload = handle.payload as unknown as {
      find: (args: Record<string, unknown>) => Promise<unknown>
    }
    const originalFind = payload.find.bind(payload)
    payload.find = async (args) => {
      const select = args.select as Record<string, unknown> | undefined
      if (
        args.collection === 'users' &&
        select?.provisioningStatus === true &&
        select?.pasSessionGeneration === true
      ) {
        const result = await originalFind(args)
        generationReadFinished()
        await resume
        return result
      }
      return originalFind(args)
    }

    const verification = verify(challenge!, code)
    try {
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([
        generationRead,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('OTP verification did not reach session finalization')),
            10_000
          )
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer)
      })
      await getAccessSuite(handle.payload).users.setRoles({
        userId: String(
          (
            await handle.payload.find({
              collection: 'users',
              where: { email: { equals: targetEmail } },
              limit: 1,
              depth: 0,
              overrideAccess: true,
              select: { id: true },
            })
          ).docs[0]?.id
        ),
        roleIds: [editorRoleId, initial.roleId],
      })
    } finally {
      resumeSessionCreation()
      payload.find = originalFind
    }

    const staleResponse = await verification
    const staleCookie = cookieFrom(staleResponse, 'session_token')
    if (staleCookie) {
      const { user } = await handle.payload.auth({ headers: new Headers({ cookie: staleCookie }) })
      expect(user).toBeNull()
    } else {
      expect(staleResponse.status).not.toBe(200)
    }

    const { challenge: freshChallenge, code: freshCode } = await startChallenge(targetEmail)
    const freshResponse = await verify(freshChallenge, freshCode)
    const freshCookie = cookieFrom(freshResponse, 'session_token')
    expect(freshCookie).toBeTruthy()
    const { user: freshUser } = await handle.payload.auth({
      headers: new Headers({ cookie: freshCookie! }),
    })
    expect(freshUser && effectiveIsSuperAdmin(freshUser as never)).toBe(true)
  })

  it('binds an OTP challenge issued after a grant to the earlier authentication generation', async () => {
    const superAdminEmail = `otp-super-admin-${randomBytes(4).toString('hex')}@rbac-int.test`
    const initial = await bootstrapSuperAdmin(handle.payload, {
      email: superAdminEmail,
      password: PASSWORD,
      firstName: 'OTP',
      lastName: 'Super Admin',
    })
    const editorRoleId = await createEditorRole(handle.payload)
    const { email: targetEmail } = await createUser()
    const target = await handle.payload.find({
      collection: 'users',
      where: { email: { equals: targetEmail } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
      select: { id: true },
    })
    const targetId = String(target.docs[0]?.id)

    let challengeCreateReached!: () => void
    let resumeChallengeCreate!: () => void
    const creationReached = new Promise<void>((resolve) => {
      challengeCreateReached = resolve
    })
    const resume = new Promise<void>((resolve) => {
      resumeChallengeCreate = resolve
    })
    const payload = handle.payload as unknown as {
      create: (args: Record<string, unknown>) => Promise<unknown>
    }
    const originalCreate = payload.create.bind(payload)
    payload.create = async (args) => {
      const data = args.data as Record<string, unknown> | undefined
      if (
        args.collection === 'pas-verifications' &&
        typeof data?.identifier === 'string' &&
        data.identifier.startsWith('2fa-') &&
        !data.identifier.startsWith('2fa-attempts-') &&
        !data.identifier.startsWith('2fa-otp-')
      ) {
        challengeCreateReached()
        await resume
      }
      return originalCreate(args)
    }

    const signInBeforeTransfer = signIn(targetEmail, PASSWORD)
    try {
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([
        creationReached,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('OTP challenge did not reach persistence')),
            10_000
          )
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer)
      })
      await getAccessSuite(handle.payload).users.setRoles({
        userId: targetId,
        roleIds: [editorRoleId, initial.roleId],
      })
    } finally {
      resumeChallengeCreate()
      payload.create = originalCreate
    }

    const challengeResponse = await signInBeforeTransfer
    expect((await json(challengeResponse)).twoFactorRedirect).toBe(true)
    const challenge = cookieFrom(challengeResponse, 'two_factor')
    expect(challenge).toBeTruthy()
    const sendOtp = await call(
      ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send,
      {},
      challenge ?? undefined
    )
    expect(sendOtp.status).toBe(200)
    const staleVerification = await verify(challenge!, codeMailedTo(targetEmail))
    const staleCookie = cookieFrom(staleVerification, 'session_token')
    if (staleCookie) {
      const { user } = await handle.payload.auth({ headers: new Headers({ cookie: staleCookie }) })
      expect(user).toBeNull()
    } else {
      expect(staleVerification.status).not.toBe(200)
    }

    const { challenge: freshChallenge, code: freshCode } = await startChallenge(targetEmail)
    const freshResponse = await verify(freshChallenge, freshCode)
    const freshCookie = cookieFrom(freshResponse, 'session_token')
    expect(freshCookie).toBeTruthy()
    const { user: freshUser } = await handle.payload.auth({
      headers: new Headers({ cookie: freshCookie! }),
    })
    expect(freshUser && effectiveIsSuperAdmin(freshUser as never)).toBe(true)
  })

  it('does not let a trusted-device refresh in flight survive a Super Admin grant', async () => {
    const superAdminEmail = `otp-super-admin-${randomBytes(4).toString('hex')}@rbac-int.test`
    const initial = await bootstrapSuperAdmin(handle.payload, {
      email: superAdminEmail,
      password: PASSWORD,
      firstName: 'OTP',
      lastName: 'Super Admin',
    })
    const editorRoleId = await createEditorRole(handle.payload)
    const { email: targetEmail } = await createUser()
    const target = await handle.payload.find({
      collection: 'users',
      where: { email: { equals: targetEmail } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
      select: { id: true },
    })
    const targetId = String(target.docs[0]?.id)

    const { challenge, code } = await startChallenge(targetEmail)
    const trustedLogin = await verify(challenge, code, { trustDevice: true })
    const trustedCookie = cookieFrom(trustedLogin, 'trust_device')
    expect(trustedCookie).toBeTruthy()

    let trustCredentialCreateReached!: () => void
    let resumeTrustCredentialCreate!: () => void
    const creationReached = new Promise<void>((resolve) => {
      trustCredentialCreateReached = resolve
    })
    const resume = new Promise<void>((resolve) => {
      resumeTrustCredentialCreate = resolve
    })
    const payload = handle.payload as unknown as {
      create: (args: Record<string, unknown>) => Promise<unknown>
    }
    const originalCreate = payload.create.bind(payload)
    payload.create = async (args) => {
      const data = args.data as Record<string, unknown> | undefined
      if (
        args.collection === 'pas-verifications' &&
        typeof data?.identifier === 'string' &&
        data.identifier.startsWith('trust-device-')
      ) {
        trustCredentialCreateReached()
        await resume
      }
      return originalCreate(args)
    }

    const signInWithTrustedDevice = call(
      '/sign-in/email',
      { email: targetEmail, password: PASSWORD },
      trustedCookie ?? undefined
    )
    try {
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([
        creationReached,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('trusted-device refresh did not reach persistence')),
            10_000
          )
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer)
      })
      await getAccessSuite(handle.payload).users.setRoles({
        userId: targetId,
        roleIds: [editorRoleId, initial.roleId],
      })
    } finally {
      resumeTrustCredentialCreate()
      payload.create = originalCreate
    }

    const staleSignIn = await signInWithTrustedDevice
    const staleSessionCookie = cookieFrom(staleSignIn, 'session_token')
    expect(staleSessionCookie).toBeTruthy()
    const { user: staleUser } = await handle.payload.auth({
      headers: new Headers({ cookie: staleSessionCookie! }),
    })
    expect(staleUser).toBeNull()
    const refreshedTrustCookie = cookieFrom(staleSignIn, 'trust_device')
    expect(refreshedTrustCookie).toBeTruthy()

    const nextSignIn = await call(
      '/sign-in/email',
      { email: targetEmail, password: PASSWORD },
      refreshedTrustCookie ?? undefined
    )
    const nextBody = await json(nextSignIn)
    expect(nextBody.twoFactorRedirect).toBe(true)
    expect(cookieFrom(nextSignIn, 'session_token')).toBeNull()
  })

  it('the challenge cookie lives as long as one code (5 minutes), not longer', async () => {
    const { email } = await createUser()
    const res = await signIn(email, PASSWORD)
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith('two_factor='))
    expect(cookie).toContain('Max-Age=300')
  })

  it('wrong password gives no challenge and no session', async () => {
    const { email } = await createUser()
    const res = await signIn(email, 'Wrong-password-1!')
    expect(res.status).toBeGreaterThanOrEqual(400)
    expect(cookieFrom(res, 'two_factor')).toBeNull()
    expect(cookieFrom(res, 'session_token')).toBeNull()
    expect((await json(res)).twoFactorRedirect).toBeUndefined()
  })

  it('wrong OTP is rejected and creates no session', async () => {
    const { email } = await createUser()
    const { challenge, code } = await startChallenge(email)
    const res = await verify(challenge, wrongCode(code))
    expect(res.status).toBeGreaterThanOrEqual(400)
    expect((await json(res)).code).toBe('INVALID_CODE')
    expect(cookieFrom(res, 'session_token')).toBeNull()
  })

  it('expired OTP is rejected (expiry aged in the database, no sleep)', async () => {
    const { email } = await createUser()
    const { challenge, code } = await startChallenge(email)
    await pool.query(
      `UPDATE pas_verifications SET expires_at = now() - interval '1 second' WHERE identifier LIKE '2fa-otp-%'`
    )
    const res = await verify(challenge, code)
    expect(res.status).toBe(400)
    expect((await json(res)).code).toBe('OTP_HAS_EXPIRED')
    expect(cookieFrom(res, 'session_token')).toBeNull()
  })

  it('reused OTP is rejected after a successful verify', async () => {
    const { email } = await createUser()
    const { challenge, code } = await startChallenge(email)
    expect((await verify(challenge, code)).status).toBe(200)
    const again = await verify(challenge, code)
    expect(again.status).toBeGreaterThanOrEqual(400)
    expect(cookieFrom(again, 'session_token')).toBeNull()
  })

  it('after 5 wrong attempts the code is dead, even when correct', async () => {
    const { email } = await createUser()
    const { challenge, code } = await startChallenge(email)
    // Rate limits are cleared here so the attempt counter is what is tested.
    for (let i = 0; i < 5; i++) {
      await clearRateLimits()
      const res = await verify(challenge, wrongCode(code))
      expect(res.status).toBe(401)
    }
    await clearRateLimits()
    const dead = await verify(challenge, code)
    expect(dead.status).toBe(400)
    expect(cookieFrom(dead, 'session_token')).toBeNull()
    await clearRateLimits()
    const stillDead = await verify(challenge, code)
    expect(stillDead.status).toBeGreaterThanOrEqual(400)
    expect(cookieFrom(stillDead, 'session_token')).toBeNull()
  })

  it('verify endpoint is rate limited to 5 attempts per 60s per client', async () => {
    const { email } = await createUser()
    const { challenge, code } = await startChallenge(email)
    const statuses: number[] = []
    for (let i = 0; i < 6; i++) statuses.push((await verify(challenge, wrongCode(code))).status)
    expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true)
    expect(statuses[5]).toBe(429)
  })

  it('send-otp is limited to one code per 30s and does not mail a second code', async () => {
    const { email } = await createUser()
    const res = await signIn(email, PASSWORD)
    const challenge = cookieFrom(res, 'two_factor') as string
    expect(
      (await call(ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send, {}, challenge)).status
    ).toBe(200)
    const limited = await call(
      ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send,
      {},
      challenge
    )
    expect(limited.status).toBe(429)
    const retryAfter = Number(limited.headers.get('X-Retry-After'))
    expect(retryAfter).toBeGreaterThan(0)
    expect(retryAfter).toBeLessThanOrEqual(30)
    expect(sent.filter((m) => m.to === email)).toHaveLength(1)
  })

  it('no session cookie before OTP and Payload auth stays anonymous', async () => {
    const { email } = await createUser()
    const res = await signIn(email, PASSWORD)
    const challenge = cookieFrom(res, 'two_factor')
    expect(cookieFrom(res, 'session_token')).toBeNull()
    const anonymous = await handle.payload.auth({
      headers: new Headers({ cookie: challenge ?? '' }),
    })
    expect(anonymous.user).toBeFalsy()

    const { challenge: ch, code } = await startChallenge(email)
    const ok = await verify(ch, code)
    const sessionCookie = cookieFrom(ok, 'session_token') as string
    const authed = await handle.payload.auth({ headers: new Headers({ cookie: sessionCookie }) })
    expect(authed.user).toBeTruthy()
  })

  it('a mail-send failure still yields no session', async () => {
    const { email } = await createUser()
    const original = handle.payload.sendEmail
    handle.payload.sendEmail = (async () => {
      throw new Error('smtp unavailable')
    }) as unknown as typeof handle.payload.sendEmail
    try {
      const res = await signIn(email, PASSWORD)
      expect((await json(res)).twoFactorRedirect).toBe(true)
      expect(cookieFrom(res, 'session_token')).toBeNull()
      const challenge = cookieFrom(res, 'two_factor') as string
      const delivery = await call(
        ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send,
        {},
        challenge
      )
      expect(delivery.status).toBe(503)
      expect(await json(delivery)).toMatchObject({ code: 'OTP_DELIVERY_FAILED' })
      expect(cookieFrom(await verify(challenge, '123456'), 'session_token')).toBeNull()
    } finally {
      handle.payload.sendEmail = original
    }
  })

  it('an existing user with twoFactorEnabled=false still gets the challenge', async () => {
    const { email } = await createUser()
    await pool.query(`UPDATE users SET two_factor_enabled = false WHERE email = $1`, [email])
    const res = await signIn(email, PASSWORD)
    expect((await json(res)).twoFactorRedirect).toBe(true)
    expect(cookieFrom(res, 'session_token')).toBeNull()
    const { rows } = await pool.query(`SELECT two_factor_enabled FROM users WHERE email = $1`, [
      email,
    ])
    expect(rows[0]?.two_factor_enabled).toBe(true)
  })

  it('trusted device is opt-in: unchecked gives a challenge, checked skips it for 14 days', async () => {
    const { email } = await createUser()
    const first = await startChallenge(email)
    const unchecked = await verify(first.challenge, first.code)
    expect(cookieFrom(unchecked, 'trust_device')).toBeNull()

    await clearRateLimits()
    const second = await startChallenge(email)
    const trusted = await verify(second.challenge, second.code, { trustDevice: true })
    expect(trusted.status).toBe(200)
    const trustCookie = trusted.headers.getSetCookie().find((c) => c.startsWith('trust_device='))
    expect(trustCookie).toContain('Max-Age=1209600')

    const trustValue = cookieFrom(trusted, 'trust_device') as string
    await clearRateLimits()
    const again = await signIn(email, PASSWORD, trustValue)
    // The session is issued directly: no two_factor challenge while the trust cookie is valid.
    expect((await json(again)).twoFactorRedirect).toBeUndefined()
    expect(cookieFrom(again, 'session_token')).not.toBeNull()
  })

  it('a trusted-device sign-in renews the cookie but never extends the opt-in deadline', async () => {
    const { email } = await createUser()
    const challenge = await startChallenge(email)
    const trusted = await verify(challenge.challenge, challenge.code, { trustDevice: true })
    expect(trusted.status).toBe(200)
    const trustValue = cookieFrom(trusted, 'trust_device') as string

    // Simulate a device that is nearly at the end of its 14 days.
    await pool.query(
      `UPDATE pas_verifications SET expires_at = now() + interval '60 seconds' WHERE identifier LIKE 'trust-device-%'`
    )
    await clearRateLimits()
    const renewed = await signIn(email, PASSWORD, trustValue)
    expect((await json(renewed)).twoFactorRedirect).toBeUndefined()
    expect(cookieFrom(renewed, 'session_token')).not.toBeNull()

    const { rows } = await pool.query(
      `SELECT EXTRACT(EPOCH FROM (expires_at - now())) AS seconds FROM pas_verifications WHERE identifier LIKE 'trust-device-%'`
    )
    expect(rows).toHaveLength(1)
    // Fixed code keeps the original deadline (about a minute); the old code reset it to 14 days.
    expect(Number(rows[0]?.seconds)).toBeLessThan(120)

    // Control: once that deadline passes, the device is challenged again.
    await pool.query(
      `UPDATE pas_verifications SET expires_at = now() - interval '1 second' WHERE identifier LIKE 'trust-device-%'`
    )
    await clearRateLimits()
    const expired = await signIn(email, PASSWORD, cookieFrom(renewed, 'trust_device') as string)
    expect((await json(expired)).twoFactorRedirect).toBe(true)
  })

  it('password reset still works and the new password still needs the OTP', async () => {
    const { email } = await createUser()
    await getAccessSuite(handle.payload).passwords.requestEmail({ email })
    // The reset mail is sent after the response returns, so poll until it is captured.
    let mail: SentMail | undefined
    for (let i = 0; i < 100 && !mail; i++) {
      mail = [...sent].reverse().find((m) => m.to === email)
      if (!mail) await new Promise((resolve) => setTimeout(resolve, 20))
    }
    const token = `${mail?.text ?? ''}${mail?.html ?? ''}`.match(/token=([A-Za-z0-9._~-]+)/)?.[1]
    expect(token).toBeDefined()

    const reset = await call('/email-and-password/reset-password', {
      token,
      newPassword: NEW_PASSWORD,
    })
    expect(reset.status).toBe(200)

    expect((await signIn(email, PASSWORD)).status).toBeGreaterThanOrEqual(400)
    const res = await signIn(email, NEW_PASSWORD)
    expect((await json(res)).twoFactorRedirect).toBe(true)
    expect(cookieFrom(res, 'session_token')).toBeNull()
  })

  it('a signed-in user can change the password with OTP on, and the new one still needs the code', async () => {
    const { email } = await createUser()
    const { challenge, code } = await startChallenge(email)
    const ok = await verify(challenge, code)
    const session = cookieFrom(ok, 'session_token') as string
    expect(session).not.toBeNull()

    const user = (await handle.payload.find({
      collection: 'users',
      where: { email: { equals: email } },
      limit: 1,
      overrideAccess: true,
    })) as { docs: Array<{ id: string }> }
    const changed = await getAccessSuite(handle.payload).passwords.change({
      userId: String(user.docs[0]?.id),
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      headers: new Headers({ cookie: session, origin: ORIGIN }),
    })
    expect(changed).toEqual({ status: true })

    expect((await signIn(email, PASSWORD)).status).toBeGreaterThanOrEqual(400)
    const res = await signIn(email, NEW_PASSWORD)
    expect((await json(res)).twoFactorRedirect).toBe(true)
    expect(cookieFrom(res, 'session_token')).toBeNull()
  })

  it('caps the codes one account can have mailed per hour, even when the client address rotates', async () => {
    const { email } = await createUser()
    const post = (path: string, body: unknown, ip: string, cookie?: string) => {
      const headers = new Headers({
        'content-type': 'application/json',
        origin: ORIGIN,
        'x-forwarded-for': ip,
      })
      if (cookie) headers.set('cookie', cookie)
      return getAccessSuiteHandler(handle.payload)(
        new Request(`${AUTH}${path}`, { method: 'POST', headers, body: JSON.stringify(body) })
      )
    }
    const statuses: number[] = []
    for (let i = 0; i < 7; i++) {
      const ip = `203.0.113.${i + 1}`
      const res = await post('/sign-in/email', { email, password: PASSWORD }, ip)
      const challenge = cookieFrom(res, 'two_factor') as string
      statuses.push(
        (await post(ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send, {}, ip, challenge))
          .status
      )
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429, 429])
    expect(sent.filter((mail) => mail.to === email)).toHaveLength(5)
  })

  it('caps failed OTP attempts across separate challenges and client addresses', async () => {
    const { email } = await createUser()
    const wrong = wrongCode('000000')

    for (let challengeIndex = 0; challengeIndex < 2; challengeIndex++) {
      const { challenge, code } = await startChallenge(email, `198.51.100.${challengeIndex + 1}`)
      for (let attempt = 0; attempt < 5; attempt++) {
        const response = await verify(
          challenge,
          wrongCode(code),
          {},
          `203.0.113.${challengeIndex * 5 + attempt + 1}`
        )
        expect(response.status).toBe(401)
      }
    }

    const { challenge, code } = await startChallenge(email, '198.51.100.3')
    expect(code).not.toBe('')
    const locked = await verify(challenge, wrong, {}, '203.0.113.99')
    expect(locked.status).toBe(429)
    expect(await json(locked)).toMatchObject({ code: 'LOGIN_OTP_ACCOUNT_LOCKED' })
    expect(sent.filter((mail) => mail.to === email)).toHaveLength(3)
  })

  it('clears the account attempt budget after a successful verification', async () => {
    const { email } = await createUser()
    const first = await startChallenge(email, '198.51.100.11')
    expect((await verify(first.challenge, wrongCode(first.code), {}, '203.0.113.11')).status).toBe(
      401
    )

    const next = await startChallenge(email, '198.51.100.12')
    expect((await verify(next.challenge, next.code, {}, '203.0.113.12')).status).toBe(200)

    const user = await handle.payload.find({
      collection: 'users',
      where: { email: { equals: email } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    const userId = String(user.docs[0]?.id)
    const key = createHash('sha256').update(`login-otp-verify-account:${userId}`).digest('hex')
    const result = await pool.query('SELECT count FROM pas_rate_limits WHERE key = $1', [key])
    expect(result.rows).toHaveLength(0)
  })

  it('two-factor management routes are not reachable', async () => {
    for (const path of ['/two-factor/enable', '/two-factor/disable', '/sign-in/username']) {
      const res = await call(path, { password: PASSWORD, method: 'otp' })
      expect(res.status).toBe(404)
    }
  })
})

describe.skipIf(!intDatabaseConfigured)('login email OTP opted out (postgres)', () => {
  let handle: RbacIntHandle

  beforeAll(async () => {
    handle = await createRbacIntPayload({ otp: false })
    handle.payload.sendEmail = (async () => {}) as unknown as typeof handle.payload.sendEmail
  })

  afterAll(async () => {
    await handle?.destroy()
  })

  beforeEach(async () => {
    await handle.reset()
  })

  it('password sign-in issues a session directly and no OTP endpoint exists', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `optout-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = (await api.users.create({
      email,
      firstName: 'Opt',
      lastName: 'Out',
      roleIds: [roleId],
    })) as { invitationId: string; inviteUrl: string }
    await api.invitations.accept({
      invitationId: issued.invitationId,
      token: new URL(issued.inviteUrl).searchParams.get('token') ?? '',
      password: PASSWORD,
    })

    const res = await getAccessSuiteHandler(handle.payload)(
      new Request(`${AUTH}/sign-in/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN },
        body: JSON.stringify({ email, password: PASSWORD }),
      })
    )
    const body = await json(res)
    expect(body.twoFactorRedirect).toBeUndefined()
    expect(typeof body.token).toBe('string')
    expect(cookieFrom(res, 'session_token')).not.toBeNull()

    const send = await getAccessSuiteHandler(handle.payload)(
      new Request(`${AUTH}/two-factor/send-otp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN },
        body: '{}',
      })
    )
    expect(send.status).toBe(404)
  })
})
