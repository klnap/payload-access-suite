import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { getAccessSuite } from '@klnap/payload-access-suite'
import { jsonRequestBody } from '../../../../tests/helpers/json-request-body'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { BA_ADMIN_SESSION_CHANNEL } from '../../../better-auth/security/admin-session'
import { API_PATH } from '../../../shared/paths/api-paths'
import { bootstrapSuperAdmin } from '../../bootstrap/services/bootstrap-super-admin'
import { canListUserSessions, canManageUserSessionsById } from '../access/can-manage-user-sessions'
import { createSessionEndpoints } from '../endpoints/sessions'

const hex = () => randomBytes(4).toString('hex')

/** Production revoke path: the HTTP endpoint handler, with its JSON error mapped to a thrown message. */
const revokeEndpoint = createSessionEndpoints('users').find(
  (e) => e.path === API_PATH.sessions.revoke && e.method === 'post'
)?.handler

if (!revokeEndpoint) throw new Error('missing sessions revoke handler')

async function revokeAs(
  payload: RbacIntHandle['payload'],
  actor: unknown,
  targetUserId: string,
  sessionId: string
): Promise<void> {
  const res = await revokeEndpoint({
    user: actor,
    payload,
    ...jsonRequestBody({ sessionId, userId: targetUserId }),
  } as never)
  if (res.status === 200) return
  const body = (await res.json().catch(() => ({}))) as { error?: string }
  throw new Error(body.error ?? `status ${res.status}`)
}

describe.skipIf(!intDatabaseConfigured)(
  'session access uses trusted target data (postgres)',
  () => {
    let handle: RbacIntHandle
    let editorActor: Record<string, unknown>
    let rootActor: Record<string, unknown>
    let editorRoleId: string
    let peerId: string
    let rootId: string

    async function actorFor(id: string) {
      const doc = await handle.payload.findByID({
        collection: 'users',
        id,
        depth: 1,
        overrideAccess: true,
      })
      return { ...(doc as Record<string, unknown>), authChannel: BA_ADMIN_SESSION_CHANNEL }
    }

    async function userWithRole(roleId: string) {
      const created = await getAccessSuite(handle.payload).users.create({
        email: `sess-${hex()}@rbac-int.test`,
        firstName: 'Session',
        lastName: 'user',
        roleIds: [roleId],

        skipInvite: true,
      })
      return String((created as { id: string }).id)
    }

    beforeAll(async () => {
      handle = await createRbacIntPayload()
    })

    afterAll(async () => {
      await handle?.destroy()
    })

    beforeEach(async () => {
      await handle.reset()
      const role = await handle.payload.create({
        collection: 'roles',
        data: {
          name: `SessionAdmin-${hex()}`,
          permissions: {
            collections: { users: { read: true, update: true } },
            globals: {},
            register: {},
          },
        },
        overrideAccess: true,
      })
      editorRoleId = String(role.id)
      const editorId = await userWithRole(String(role.id))
      peerId = await userWithRole(String(role.id))
      const root = await bootstrapSuperAdmin(handle.payload, {
        email: `root-${hex()}@rbac-int.test`,
        password: 'Aa1!aaaaaaaaaaaa',
        firstName: 'Super Admin',
        lastName: 'Tester',
      })
      rootId = String(root.userId)
      editorActor = await actorFor(editorId)
      rootActor = await actorFor(rootId)
    })

    it('M2: depth-0 document data cannot authorize (roles are bare ids)', async () => {
      const depth0Peer = await handle.payload.findByID({
        collection: 'users',
        id: peerId,
        depth: 0,
        overrideAccess: true,
      })
      // What the admin edit view hands the field hook: roles unpopulated → looks roleless.
      expect(
        canListUserSessions({
          actor: editorActor as never,
          targetUserId: peerId,
          usersCollectionSlug: 'users',
          target: depth0Peer as never,
        })
      ).toBe(false)
    })

    it('M2: authorized non-SuperAdmin admin can manage a peer once the target is loaded from the DB', async () => {
      expect(
        await canManageUserSessionsById({
          payload: handle.payload,
          actor: editorActor as never,
          targetUserId: peerId,
          usersCollectionSlug: 'users',
        })
      ).toBe(true)
    })

    it('M2: SuperAdmin accounts stay protected from non-SuperAdmin admins', async () => {
      expect(
        await canManageUserSessionsById({
          payload: handle.payload,
          actor: editorActor as never,
          targetUserId: rootId,
          usersCollectionSlug: 'users',
        })
      ).toBe(false)
    })

    it('M2: an unknown target is denied', async () => {
      expect(
        await canManageUserSessionsById({
          payload: handle.payload,
          actor: editorActor as never,
          targetUserId: '00000000-0000-7000-8000-000000000000',
          usersCollectionSlug: 'users',
        })
      ).toBe(false)
    })

    it('M1: anonymous callers cannot revoke any session', async () => {
      await expect(revokeAs(handle.payload, null, rootId, 'any-session-id')).rejects.toThrow(
        'Unauthorized'
      )
    })

    it('M1: a non-SuperAdmin admin cannot revoke a SuperAdmin session', async () => {
      await expect(
        revokeAs(handle.payload, editorActor, rootId, 'root-session-id')
      ).rejects.toThrow('Forbidden')
    })

    it('M1: authorization passes for a peer (the service then reports the unknown session)', async () => {
      await expect(
        revokeAs(handle.payload, editorActor, peerId, 'not-a-real-session')
      ).rejects.toThrow('Session not found')
    })

    it('M1: SuperAdmin may manage another account', async () => {
      await expect(
        revokeAs(handle.payload, rootActor, peerId, 'not-a-real-session')
      ).rejects.toThrow('Session not found')
    })

    it('rechecks the actor after a role change commits while the request body is being read', async () => {
      let releaseBody!: () => void
      let signalBodyRead!: () => void
      const bodyRead = new Promise<void>((resolve) => {
        signalBodyRead = resolve
      })
      const body = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            signalBodyRead()
            return new Promise<void>((resolve) => {
              releaseBody = () => {
                controller.enqueue(
                  new TextEncoder().encode(
                    JSON.stringify({
                      sessionId: 'not-a-real-session',
                      userId: String(editorActor.id),
                    })
                  )
                )
                controller.close()
                resolve()
              }
            })
          },
        },
        { highWaterMark: 0 }
      )
      const pending = revokeEndpoint({
        user: rootActor,
        payload: handle.payload,
        body,
        headers: new Headers({ 'content-type': 'application/json' }),
      } as never)

      await bodyRead
      const systemRole = (
        await handle.payload.find({
          collection: 'roles',
          where: { pasSystemRole: { equals: 'super-admin' } },
          limit: 1,
          overrideAccess: true,
        })
      ).docs[0]!
      const users = getAccessSuite(handle.payload).users
      await users.setRoles({ userId: editorActor.id!, roleIds: [editorRoleId, systemRole.id] })
      await users.setRoles({ userId: rootActor.id!, roleIds: [editorRoleId] })
      releaseBody()

      const response = await pending
      expect(response.status).toBe(403)
    })
  }
)
