import type { Endpoint } from 'payload'
import { getAccessSuite } from '../../../payload/context/access-suite-surface'
import { getRegisteredHost } from '../../../payload/context/host-registry'
import { parseJsonBody } from '../../../shared/http/parse-json-body'
import { requestHeaders } from '../../../shared/http/request-headers'
import { API_PATH } from '../../../shared/paths/api-paths'
import { loadUserForAccessCheck, resolveActor, resolveCurrentActor } from '../../rbac/index'
import { canListUserSessions, canManageUserSessionsById } from '../access/can-manage-user-sessions'

export function createSessionEndpoints(usersSlug: string): Endpoint[] {
  return [
    {
      path: API_PATH.sessions.list,
      method: 'get',
      handler: async (req) => {
        const actor = await resolveCurrentActor(req, usersSlug)
        if (!actor) return Response.json({ error: 'Unauthorized' }, { status: 401 })
        const targetUserId = String(actor.id)
        if (
          !canListUserSessions({
            actor: actor as never,
            targetUserId,
            usersCollectionSlug: usersSlug,
          })
        ) {
          return Response.json({ error: 'Forbidden' }, { status: 403 })
        }
        try {
          const sessions = await getAccessSuite(req.payload).sessions.list({
            targetUserId,
            headers: requestHeaders(req),
          })
          return Response.json({ sessions })
        } catch (err) {
          const message = err instanceof Error ? err.message : 'List failed'
          return Response.json({ error: message }, { status: 500 })
        }
      },
    },
    {
      path: API_PATH.users.sessions,
      method: 'get',
      handler: async (req) => {
        const actor = await resolveCurrentActor(req, usersSlug)
        if (!actor) return Response.json({ error: 'Unauthorized' }, { status: 401 })
        let userId = ''
        try {
          const url = new URL(req.url ?? 'http://payload.invalid/', 'http://payload.invalid')
          userId = url.searchParams.get('userId')?.trim() ?? ''
        } catch {
          userId = ''
        }
        if (!userId) {
          return Response.json({ error: 'userId required' }, { status: 400 })
        }
        const target =
          String(actor.id) === userId
            ? undefined
            : await loadUserForAccessCheck(req, usersSlug, userId)
        if (
          !canListUserSessions({
            actor: actor as never,
            targetUserId: userId,
            usersCollectionSlug: usersSlug,
            ...(String(actor.id) === userId ? undefined : { target }),
          })
        ) {
          return Response.json({ error: 'Forbidden' }, { status: 403 })
        }
        try {
          const sessions = await getAccessSuite(req.payload).sessions.list({
            targetUserId: userId,
            headers: requestHeaders(req),
          })
          return Response.json({ sessions })
        } catch (err) {
          const message = err instanceof Error ? err.message : 'List failed'
          return Response.json({ error: message }, { status: 500 })
        }
      },
    },
    {
      path: API_PATH.sessions.revoke,
      method: 'post',
      handler: async (req) => {
        if (!resolveActor(req)) {
          return Response.json({ error: 'Unauthorized' }, { status: 401 })
        }
        const parsed = await parseJsonBody<{ sessionId?: string; userId?: string }>(req)
        if ('response' in parsed) return parsed.response
        const body = parsed.body
        const sessionId = body?.sessionId?.trim() || undefined
        if (!sessionId) {
          return Response.json({ error: 'sessionId required' }, { status: 400 })
        }
        return getRegisteredHost(req.payload).withAdvisoryLocks(
          [{ kind: 'SUPER_ADMIN_GUARD' }],
          async () => {
            const actor = await resolveCurrentActor(req, usersSlug)
            if (!actor) return Response.json({ error: 'Unauthorized' }, { status: 401 })
            const targetUserId = body?.userId?.trim() || String(actor.id)
            // Single authorization decision for session access, shared with field hooks and tests.
            if (
              !(await canManageUserSessionsById({
                payload: req.payload,
                actor: actor as never,
                targetUserId,
                usersCollectionSlug: usersSlug,
              }))
            ) {
              return Response.json({ error: 'Forbidden' }, { status: 403 })
            }
            try {
              await getAccessSuite(req.payload).sessions.revoke({ targetUserId, sessionId })
              return Response.json({ ok: true })
            } catch (err) {
              const message = err instanceof Error ? err.message : 'Revoke failed'
              const status = message.includes('not found') ? 404 : 400
              return Response.json({ error: message }, { status })
            }
          }
        )
      },
    },
  ]
}
