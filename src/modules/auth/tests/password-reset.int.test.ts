import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { randomBytes, randomUUID } from 'node:crypto'
import { getAccessSuite } from '@klnap/payload-access-suite'
import {
  createEditorRole,
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { extractPool, type PgPool } from '../../../database/postgres/pg-host'
import { getAccessSuiteHandler } from '../../../payload/context/access-suite-surface'

const ORIGIN = 'http://rbac-int.test'
const AUTH = `${ORIGIN}/api/access-suite/auth`
const PASSWORD = 'Cc3!cccccccccc'
const NEW_PASSWORD = 'Dd4!dddddddddd'

type SentMail = { to: string; text?: string; html?: string }

function json(res: Response): Promise<Record<string, unknown>> {
  return res.json().catch(() => ({})) as Promise<Record<string, unknown>>
}

describe.skipIf(!intDatabaseConfigured)('password reset (Better Auth, Payload, postgres)', () => {
  let handle: RbacIntHandle
  let pool: PgPool
  let sent: SentMail[] = []

  const call = (path: string, body: unknown, method = 'POST', cookie?: string) => {
    const headers = new Headers({ 'content-type': 'application/json', origin: ORIGIN })
    if (cookie) headers.set('cookie', cookie)
    return getAccessSuiteHandler(handle.payload)(
      new Request(`${AUTH}${path}`, {
        method,
        headers,
        body: method === 'GET' ? undefined : JSON.stringify(body),
      })
    )
  }

  async function createUser() {
    const email = `password-reset-${randomBytes(5).toString('hex')}@rbac-int.test`
    const roleId = await createEditorRole(handle.payload)
    const invitation = (await getAccessSuite(handle.payload).users.create({
      email,
      firstName: 'Password',
      lastName: 'Reset Test User',
      roleIds: [roleId],
    })) as { invitationId: string; inviteUrl: string }
    const token = new URL(invitation.inviteUrl).searchParams.get('token') ?? ''
    const accepted = await getAccessSuite(handle.payload).invitations.accept({
      invitationId: invitation.invitationId,
      token,
      password: PASSWORD,
    })
    expect((accepted as { status?: boolean }).status).toBe(true)
    sent = []
    return email
  }

  async function issueResetToken(email: string) {
    await getAccessSuite(handle.payload).passwords.requestEmail({ email })
    let message: SentMail | undefined
    for (let i = 0; i < 100 && !message; i++) {
      message = [...sent].reverse().find((item) => item.to === email)
      if (!message) await new Promise((resolve) => setTimeout(resolve, 20))
    }
    const match = `${message?.text ?? ''}\n${message?.html ?? ''}`.match(
      /[?&]token=([A-Za-z0-9._~-]+)/
    )
    if (!match?.[1]) throw new Error('Password reset email did not contain a token')
    return match[1]
  }

  const signIn = (email: string, password: string) => call('/sign-in/email', { email, password })

  beforeAll(async () => {
    handle = await createRbacIntPayload()
    pool = extractPool(handle.payload)
    handle.payload.sendEmail = (async (message: SentMail) => {
      sent.push({ to: String(message.to), text: message.text, html: message.html })
    }) as unknown as typeof handle.payload.sendEmail
  })

  afterAll(async () => {
    await handle?.destroy()
  })

  beforeEach(async () => {
    await handle.reset()
    sent = []
  })

  it('accepts a valid new password, invalidates the old session and consumes its token once', async () => {
    const email = await createUser()
    const resetToken = await issueResetToken(email)
    const oldSession = await signIn(email, PASSWORD)
    expect(oldSession.status).toBe(200)
    const sessionCookie = oldSession.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith('session_token='))
      ?.split(';')[0]
    expect(sessionCookie).toBeDefined()
    expect(
      (await (await call('/get-session', {}, 'GET', sessionCookie)).json())?.user
    ).toBeDefined()
    expect(
      (await handle.payload.auth({ headers: new Headers({ cookie: sessionCookie! }) })).user
    ).toBeDefined()

    const before = await call('/email-and-password/reset-password', {
      token: resetToken,
      newPassword: NEW_PASSWORD,
    })
    expect(before.status).toBe(200)
    expect((await json(before)).status).toBe(true)

    const replay = await call('/email-and-password/reset-password', {
      token: resetToken,
      newPassword: 'Ee5!eeeeeeeeee',
    })
    expect(replay.status).toBe(400)
    expect((await json(replay)).code).toBe('INVALID_TOKEN')

    const oldPassword = await signIn(email, PASSWORD)
    expect(oldPassword.status).toBeGreaterThanOrEqual(400)
    const newPassword = await signIn(email, NEW_PASSWORD)
    expect(newPassword.status).toBe(200)
    expect((await json(newPassword)).user).toBeDefined()

    const staleSession = await call('/get-session', {}, 'GET', sessionCookie)
    expect(staleSession.status).toBe(200)
    expect(await staleSession.json()).toBeNull()
  })

  it('does not expose a persisted session after its user generation changes', async () => {
    const email = await createUser()
    const signedIn = await signIn(email, PASSWORD)
    expect(signedIn.status).toBe(200)
    const sessionCookie = signedIn.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith('session_token='))
      ?.split(';')[0]
    expect(sessionCookie).toBeDefined()

    const user = await pool.query('SELECT id, pas_session_generation FROM users WHERE email = $1', [
      email,
    ])
    expect(user.rows).toHaveLength(1)
    const session = await pool.query(
      'SELECT id, pas_session_generation FROM pas_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
      [user.rows[0]?.id]
    )
    expect(session.rows).toHaveLength(1)
    expect(session.rows[0]?.pas_session_generation).toBe(user.rows[0]?.pas_session_generation)

    await pool.query('UPDATE users SET pas_session_generation = $1 WHERE id = $2', [
      randomUUID(),
      user.rows[0]?.id,
    ])
    const stillPersisted = await pool.query('SELECT id FROM pas_sessions WHERE id = $1', [
      session.rows[0]?.id,
    ])
    expect(stillPersisted.rows).toHaveLength(1)

    const staleSession = await call('/get-session', {}, 'GET', sessionCookie)
    expect(staleSession.status).toBe(200)
    expect(await staleSession.json()).toBeNull()
  })

  it('fails closed on missing, invalid, or non-ready persisted provisioning state', async () => {
    const email = await createUser()
    const signedIn = await signIn(email, PASSWORD)
    expect(signedIn.status).toBe(200)
    const sessionCookie = signedIn.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith('session_token='))
      ?.split(';')[0]
    expect(sessionCookie).toBeDefined()

    const user = await pool.query('SELECT id, provisioning_status FROM users WHERE email = $1', [
      email,
    ])
    expect(user.rows).toHaveLength(1)
    const userId = user.rows[0]?.id
    expect(user.rows[0]?.provisioning_status).toBe('none')

    for (const status of [null, 'provisioning', 'deleting']) {
      await pool.query('UPDATE users SET provisioning_status = $1 WHERE id = $2', [status, userId])

      const sessionResponse = await call('/get-session', {}, 'GET', sessionCookie)
      expect(sessionResponse.status).toBe(200)
      expect(await sessionResponse.json()).toBeNull()

      const { user: authenticatedUser } = await handle.payload.auth({
        headers: new Headers({ cookie: sessionCookie! }),
      })
      expect(authenticatedUser).toBeNull()
    }

    await pool.query("UPDATE users SET provisioning_status = 'provisioning' WHERE id = $1", [
      userId,
    ])
    const provisioningAttempt = await signIn(email, PASSWORD)
    expect(provisioningAttempt.status).toBeGreaterThanOrEqual(400)
    expect(
      provisioningAttempt.headers
        .getSetCookie()
        .some((cookie) => cookie.startsWith('session_token='))
    ).toBe(false)
    await pool.query("UPDATE users SET provisioning_status = 'deleting' WHERE id = $1", [userId])

    let invalidStatusError: unknown
    try {
      await pool.query('UPDATE users SET provisioning_status = $1 WHERE id = $2', [
        'corrupt-status',
        userId,
      ])
    } catch (error) {
      invalidStatusError = error
    }
    expect(invalidStatusError).toBeDefined()
    const unchangedStatus = await pool.query(
      'SELECT provisioning_status FROM users WHERE id = $1',
      [userId]
    )
    expect(unchangedStatus.rows[0]?.provisioning_status).toBe('deleting')

    await pool.query("UPDATE users SET provisioning_status = 'none' WHERE id = $1", [userId])
    await pool.query('UPDATE users SET is_active = false WHERE id = $1', [userId])
    const inactiveSession = await call('/get-session', {}, 'GET', sessionCookie)
    expect(await inactiveSession.json()).toBeNull()
    expect(
      (await handle.payload.auth({ headers: new Headers({ cookie: sessionCookie! }) })).user
    ).toBeNull()
  })

  it('rejects overlong passwords as validation errors without consuming the token', async () => {
    const email = await createUser()
    const resetToken = await issueResetToken(email)
    const oldPassword = await signIn(email, PASSWORD)
    expect(oldPassword.status).toBe(200)

    const weakPassword = await call('/email-and-password/reset-password', {
      token: resetToken,
      newPassword: 'weak',
    })
    expect(weakPassword.status).toBe(400)
    expect((await json(weakPassword)).code).toBe('VALIDATION_ERROR')

    const overlongPassword = `Aa1!${'b'.repeat(128)}`
    const rejected = await call('/email-and-password/reset-password', {
      token: resetToken,
      newPassword: overlongPassword,
    })
    const error = await json(rejected)
    expect(rejected.status).toBe(400)
    expect(error.code).toBe('PASSWORD_TOO_LONG')

    const oldStillWorks = await signIn(email, PASSWORD)
    expect(oldStillWorks.status).toBe(200)
    const retry = await call('/email-and-password/reset-password', {
      token: resetToken,
      newPassword: NEW_PASSWORD,
    })
    expect(retry.status).toBe(200)
    const newWorks = await signIn(email, NEW_PASSWORD)
    expect(newWorks.status).toBe(200)
  })

  it('rejects expired tokens without changing the existing credential', async () => {
    const email = await createUser()
    const resetToken = await issueResetToken(email)
    const user = await handle.payload.find({
      collection: 'users',
      where: { email: { equals: email } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    const userId = String(user.docs[0]?.id)
    const invalid = await call('/email-and-password/reset-password', {
      token: randomBytes(32).toString('hex'),
      newPassword: NEW_PASSWORD,
    })
    expect(invalid.status).toBe(400)
    expect((await json(invalid)).code).toBe('INVALID_TOKEN')

    await pool.query(
      "UPDATE pas_verifications SET expires_at = now() - interval '1 second' WHERE value = $1",
      [userId]
    )

    const expired = await call('/email-and-password/reset-password', {
      token: resetToken,
      newPassword: NEW_PASSWORD,
    })
    expect(expired.status).toBe(400)
    expect((await json(expired)).code).toBe('INVALID_TOKEN')
    expect((await signIn(email, PASSWORD)).status).toBe(200)
  })

  it('does not consume the token or change the password when credential persistence fails', async () => {
    const email = await createUser()
    const resetToken = await issueResetToken(email)
    const oldSession = await signIn(email, PASSWORD)
    const sessionCookie = oldSession.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith('session_token='))
      ?.split(';')[0]
    expect(sessionCookie).toBeDefined()

    const payload = handle.payload as unknown as {
      update: (args: unknown) => Promise<unknown>
    }
    const update = payload.update
    payload.update = (args) => {
      if (
        typeof args === 'object' &&
        args !== null &&
        'collection' in args &&
        args.collection === 'pas-accounts'
      ) {
        throw new Error('synthetic credential persistence failure')
      }
      return update.call(handle.payload, args)
    }

    let failed: Response
    try {
      failed = await call('/email-and-password/reset-password', {
        token: resetToken,
        newPassword: NEW_PASSWORD,
      })
    } finally {
      payload.update = update
    }

    expect(failed.status).toBeGreaterThanOrEqual(400)
    expect((await signIn(email, PASSWORD)).status).toBe(200)
    if (sessionCookie) {
      const session = await call('/get-session', {}, 'GET', sessionCookie)
      expect(await session.json()).not.toBeNull()
    }
    const retry = await call('/email-and-password/reset-password', {
      token: resetToken,
      newPassword: NEW_PASSWORD,
    })
    expect(retry.status).toBe(200)
    expect((await signIn(email, NEW_PASSWORD)).status).toBe(200)
  })
})
