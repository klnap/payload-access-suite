import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { randomBytes } from 'node:crypto'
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

const ORIGIN = 'http://rbac-int.test'
const AUTH = `${ORIGIN}/api/access-suite/auth`
const PASSWORD = 'Cc3!cccccccccc'
const USERS_SLUG = 'usersadminers'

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

describe.skipIf(!intDatabaseConfigured)(
  `custom admin collection "${USERS_SLUG}" (postgres)`,
  () => {
    let handle: RbacIntHandle
    let pool: PgPool
    let sent: SentMail[] = []

    const call = (path: string, body: unknown, cookie?: string) => {
      const headers = new Headers({ 'content-type': 'application/json', origin: ORIGIN })
      if (cookie) headers.set('cookie', cookie)
      return getAccessSuiteHandler(handle.payload)(
        new Request(`${AUTH}${path}`, { method: 'POST', headers, body: JSON.stringify(body) })
      )
    }

    const signIn = (email: string, password: string) => call('/sign-in/email', { email, password })

    /** Latest 6-digit code mailed to `to`. Mail is captured by replacing the host sendEmail. */
    function codeMailedTo(to: string): string {
      const mail = [...sent].reverse().find((m) => m.to === to)
      const body = `${mail?.text ?? ''}\n${mail?.html ?? ''}`
      const code = body.match(/(?<!\d)(\d{6})(?!\d)/)?.[1]
      if (!code) throw new Error(`no OTP mailed to ${to}`)
      return code
    }

    /** Creates and activates a user in the custom collection, optionally stripped of its roles. */
    async function createUser(
      options: { withoutRoles?: boolean } = {}
    ): Promise<{ email: string }> {
      const api = getAccessSuite(handle.payload)
      // Read access to the custom admin collection itself, so the access-wrapper test can read it.
      const roleId = await createEditorRole(handle.payload, { [USERS_SLUG]: { read: true } })
      const email = `custom-${randomBytes(4).toString('hex')}@rbac-int.test`
      const issued = (await api.users.create({
        email,
        firstName: 'Custom',
        lastName: 'Collection User',
        roleIds: [roleId],
      })) as { invitationId: string; inviteUrl: string }
      const accepted = (await api.invitations.accept({
        invitationId: issued.invitationId,
        token: new URL(issued.inviteUrl).searchParams.get('token') ?? '',
        password: PASSWORD,
      })) as { status?: boolean }
      expect(accepted.status).toBe(true)
      if (options.withoutRoles) {
        // createSharedUser requires a role, so the role link is removed afterwards.
        await pool.query(`DELETE FROM "${USERS_SLUG}_rels" WHERE path = 'roles'`)
      }
      // Invitation mail is not part of the OTP assertions.
      sent = []
      return { email }
    }

    /** Password step, then the UI's send-otp call. Returns the challenge cookie and the mailed code. */
    async function startChallenge(email: string) {
      const res = await signIn(email, PASSWORD)
      expect(res.status).toBe(200)
      expect((await json(res)).twoFactorRedirect).toBe(true)
      const challenge = cookieFrom(res, 'two_factor')
      expect(challenge).not.toBeNull()
      expect(
        (
          await call(
            ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send,
            {},
            challenge ?? undefined
          )
        ).status
      ).toBe(200)
      return { challenge: challenge as string, code: codeMailedTo(email) }
    }

    /** Full OTP sign-in. Returns the session cookie for the custom collection user. */
    async function signInWithOtp(email: string): Promise<string> {
      const { challenge, code } = await startChallenge(email)
      const ok = await call(
        ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.verify,
        { code },
        challenge
      )
      expect(ok.status).toBe(200)
      const session = cookieFrom(ok, 'session_token')
      expect(session).not.toBeNull()
      return session as string
    }

    beforeAll(async () => {
      handle = await createRbacIntPayload({ otp: true, usersSlug: USERS_SLUG })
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

    it('admin.user is the custom collection', () => {
      expect(handle.payload.config.admin.user).toBe(USERS_SLUG)
    })

    it('OTP sign-in issues a challenge first, then a correct code gives a session for the custom collection user', async () => {
      const { email } = await createUser()

      const res = await signIn(email, PASSWORD)
      expect((await json(res)).twoFactorRedirect).toBe(true)
      expect(cookieFrom(res, 'session_token')).toBeNull()

      const session = await signInWithOtp(email)
      const authed = await handle.payload.auth({ headers: new Headers({ cookie: session }) })
      expect(authed.user?.collection).toBe(USERS_SLUG)
      expect(authed.user?.email).toBe(email)
    })

    it('an admin-capable custom collection user passes canAccessAdmin and reads its collection through access wrappers', async () => {
      const { email } = await createUser()
      const session = await signInWithOtp(email)

      const { user } = await handle.payload.auth({ headers: new Headers({ cookie: session }) })
      expect(user).toBeTruthy()
      expect(getAccessSuite(handle.payload).permissions.canAccessAdmin(user)).toBe(true)

      const found = await handle.payload.find({
        collection: USERS_SLUG,
        where: { email: { equals: email } },
        user: user as never,
        overrideAccess: false,
        depth: 0,
      })
      expect(found.docs).toHaveLength(1)
      expect(found.docs[0]?.email).toBe(email)
    })

    it('a custom collection user without roles is refused by canAccessAdmin', async () => {
      const { email } = await createUser({ withoutRoles: true })
      const session = await signInWithOtp(email)

      const { user } = await handle.payload.auth({ headers: new Headers({ cookie: session }) })
      expect(user?.collection).toBe(USERS_SLUG)
      expect(getAccessSuite(handle.payload).permissions.canAccessAdmin(user)).toBe(false)
    })
  }
)
