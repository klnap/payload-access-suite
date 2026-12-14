import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { getAccessSuite } from '@klnap/payload-access-suite'
import { handleEndpoints } from 'payload'
import {
  createEditorRole,
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { getAccessSuiteHandler } from '../../../payload/context/access-suite-surface'

const ORIGIN = 'http://rbac-int.test'
const PASSWORD = 'Cc3!cccccccccc'

describe.skipIf(!intDatabaseConfigured)(
  'native Payload logout ends the Access Suite session',
  () => {
    let handle: RbacIntHandle

    beforeAll(async () => {
      handle = await createRbacIntPayload({ nativeUsersAuth: true })
    })

    afterAll(async () => {
      await handle?.destroy()
    })

    beforeEach(async () => {
      await handle.reset()
    })

    const auth = (path: string, init: { method?: string; body?: unknown; cookie?: string }) => {
      const headers = new Headers({ 'content-type': 'application/json', origin: ORIGIN })
      if (init.cookie) headers.set('cookie', init.cookie)
      return getAccessSuiteHandler(handle.payload)(
        new Request(`${ORIGIN}/api/access-suite/auth${path}`, {
          method: init.method ?? 'POST',
          headers,
          body: init.method === 'GET' ? undefined : JSON.stringify(init.body ?? {}),
        })
      )
    }

    it('invalidates the session cookie after POST /api/users/logout', async () => {
      const email = `native-logout-${randomBytes(5).toString('hex')}@rbac-int.test`
      const roleId = await createEditorRole(handle.payload)
      const invitation = (await getAccessSuite(handle.payload).users.create({
        email,
        firstName: 'Native',
        lastName: 'Logout User',
        roleIds: [roleId],
      })) as { invitationId: string; inviteUrl: string }
      const accepted = await getAccessSuite(handle.payload).invitations.accept({
        invitationId: invitation.invitationId,
        token: new URL(invitation.inviteUrl).searchParams.get('token') ?? '',
        password: PASSWORD,
      })
      expect((accepted as { status?: boolean }).status).toBe(true)

      const signedIn = await auth('/sign-in/email', { body: { email, password: PASSWORD } })
      expect(signedIn.status).toBe(200)
      const cookie = signedIn.headers
        .getSetCookie()
        .map((entry) => entry.split(';')[0])
        .filter((entry) => !entry.endsWith('='))
        .join('; ')
      expect(cookie).toContain('session_token=')

      const before = await auth('/get-session', { method: 'GET', cookie })
      expect(((await before.json()) as { user?: { email?: string } } | null)?.user?.email).toBe(
        email
      )

      const logout = await handleEndpoints({
        config: handle.payload.config,
        payloadInstanceCacheKey: handle.cacheKey,
        request: new Request(`${ORIGIN}/api/users/logout`, {
          method: 'POST',
          headers: { cookie, origin: ORIGIN },
        }),
      })
      expect(logout.status).toBeLessThan(500)

      const after = await auth('/get-session', { method: 'GET', cookie })
      const body = (await after.json().catch(() => null)) as { user?: unknown } | null
      expect(body?.user ?? null).toBeNull()
    })

    it('POST /api/users/logout?allSessions=true ends every session of the user', async () => {
      const email = `native-logout-all-${randomBytes(5).toString('hex')}@rbac-int.test`
      const roleId = await createEditorRole(handle.payload)
      const invitation = (await getAccessSuite(handle.payload).users.create({
        email,
        firstName: 'Native',
        lastName: 'Logout All',
        roleIds: [roleId],
      })) as { invitationId: string; inviteUrl: string }
      await getAccessSuite(handle.payload).invitations.accept({
        invitationId: invitation.invitationId,
        token: new URL(invitation.inviteUrl).searchParams.get('token') ?? '',
        password: PASSWORD,
      })
      const signIn = async () => {
        const response = await auth('/sign-in/email', { body: { email, password: PASSWORD } })
        expect(response.status).toBe(200)
        return response.headers
          .getSetCookie()
          .map((entry) => entry.split(';')[0])
          .filter((entry) => !entry.endsWith('='))
          .join('; ')
      }
      const first = await signIn()
      const second = await signIn()
      const userOf = async (cookie: string) =>
        (
          (await (
            await auth('/get-session', { method: 'GET', cookie })
          )
            .json()
            .catch(() => null)) as {
            user?: unknown
          } | null
        )?.user ?? null
      expect(await userOf(second)).not.toBeNull()

      await handleEndpoints({
        config: handle.payload.config,
        payloadInstanceCacheKey: handle.cacheKey,
        request: new Request(`${ORIGIN}/api/users/logout?allSessions=true`, {
          method: 'POST',
          headers: { cookie: first, origin: ORIGIN },
        }),
      })

      expect(await userOf(first)).toBeNull()
      expect(await userOf(second)).toBeNull()
    })
  }
)
