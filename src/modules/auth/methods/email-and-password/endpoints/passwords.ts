import type { Endpoint } from 'payload'
import { getAccessSuite } from '../../../../../payload/context/access-suite-surface'
import {
  getRegisteredHost,
  sendAuthenticatedPasswordEmail,
} from '../../../../../payload/context/host-registry'
import type { RateLimitOptions } from '../../../../../plugin/config/types'
import { parseJsonBody } from '../../../../../shared/http/parse-json-body'
import { API_PATH } from '../../../../../shared/paths/api-paths'
import {
  canManageTargetCredentials,
  loadUserForAccessCheck,
  pluginCollectionPermission,
  requireAdminPermission,
  resolveCurrentActor,
} from '../../../../rbac/index'

export function createPasswordEndpoints(ctx: {
  usersSlug: string
  sourceAddress?: RateLimitOptions['sourceAddress']
}): Endpoint[] {
  return [
    {
      path: API_PATH.users.requestPasswordEmail,
      method: 'post',
      handler: async (req) => {
        const parsed = await parseJsonBody<{ email?: string }>(req)
        if ('response' in parsed) return parsed.response
        const body = parsed.body
        const email = body?.email?.trim()
        if (!email) {
          return Response.json({ error: 'email required' }, { status: 400 })
        }
        // Without a host resolver, or when it returns undefined, the per-source limit is off.
        const sourceAddress = ctx.sourceAddress?.(req as Request)
        try {
          const result = await getAccessSuite(req.payload).passwords.requestEmail({
            email,
            sourceAddress,
          })
          return Response.json(result)
        } catch (err) {
          if (err instanceof Error && err.message === 'forgot password disabled') {
            return Response.json({ error: 'Request unavailable' }, { status: 404 })
          }
          req.payload.logger.error({ err }, 'Password recovery request failed')
          return Response.json(
            { error: 'Unable to complete your request. Try again.' },
            { status: 500 }
          )
        }
      },
    },
    {
      path: API_PATH.users.sendPasswordReset,
      method: 'post',
      handler: async (req) => {
        const guard = requireAdminPermission(req, ctx.usersSlug, 'update')
        if ('response' in guard) return guard.response
        const parsed = await parseJsonBody<{ userId?: string | number }>(req)
        if ('response' in parsed) return parsed.response
        const body = parsed.body
        const userId =
          typeof body?.userId === 'string'
            ? body.userId.trim()
            : Number.isSafeInteger(body?.userId)
              ? String(body?.userId)
              : ''
        if (!userId) {
          return Response.json({ error: 'userId required' }, { status: 400 })
        }
        return getRegisteredHost(req.payload).withAdvisoryLocks(
          [{ kind: 'SUPER_ADMIN_GUARD' }],
          async () => {
            const actor = await resolveCurrentActor(req, ctx.usersSlug)
            if (!actor || !pluginCollectionPermission(actor as never, ctx.usersSlug, 'update')) {
              return Response.json({ error: 'Forbidden' }, { status: 403 })
            }
            const target = await loadUserForAccessCheck(req, ctx.usersSlug, userId)
            if (!canManageTargetCredentials(actor as never, target)) {
              return Response.json({ error: 'Forbidden' }, { status: 403 })
            }
            const input = { userId, callerId: actor.id!, channel: 'admin' as const }
            try {
              await sendAuthenticatedPasswordEmail(req.payload, { ...input, kind: 'reset' })
              return Response.json({ ok: true, kind: 'reset' as const })
            } catch (err) {
              const message = err instanceof Error ? err.message : 'Send failed'
              if (message.includes('no credential')) {
                try {
                  await sendAuthenticatedPasswordEmail(req.payload, { ...input, kind: 'set' })
                  return Response.json({ ok: true, kind: 'set' as const })
                } catch (setErr) {
                  const setMessage = setErr instanceof Error ? setErr.message : 'Send failed'
                  return Response.json({ error: setMessage }, { status: 400 })
                }
              }
              const status = message.includes('not found')
                ? 400
                : message.includes('inactive') || message.includes('provisioning')
                  ? 400
                  : message.includes('disabled')
                    ? 404
                    : 400
              return Response.json({ error: message }, { status })
            }
          }
        )
      },
    },
  ]
}
