import type { Endpoint } from 'payload'
import { isStrongPassword, passwordPolicyMessage } from '../../../core/identity/password-policy'
import { getAccessSuite } from '../../../payload/context/access-suite-surface'
import { sendAuthenticatedPasswordEmail } from '../../../payload/context/host-registry'
import { parseJsonBody } from '../../../shared/http/parse-json-body'
import { requestHeaders } from '../../../shared/http/request-headers'
import { ACCOUNT_API_PATH, ACCOUNT_LINK_METHOD } from '../../../shared/paths/account-api-paths'
import { resolveActor } from '../../rbac/index'
import { isCurrentSessionFresh, reauthRequiredResponse } from '../../sessions/index'

function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status })
}

export function createAccountEndpoints(): Endpoint[] {
  const endpoints: Endpoint[] = []

  endpoints.push({
    path: ACCOUNT_API_PATH.changePassword,
    method: 'post',
    handler: async (req) => {
      const actor = resolveActor(req)
      if (!actor) return jsonError('Unauthorized', 401)
      const parsed = await parseJsonBody<{ currentPassword?: string; newPassword?: string }>(req)
      if ('response' in parsed) return parsed.response
      const body = parsed.body
      const currentPassword = body?.currentPassword?.trim() ?? ''
      const newPassword = body?.newPassword ?? ''
      if (!currentPassword || !newPassword) {
        return jsonError('currentPassword and newPassword required', 400)
      }
      try {
        await getAccessSuite(req.payload).passwords.change({
          userId: String(actor.id),
          currentPassword,
          newPassword,
          headers: requestHeaders(req),
        })
        return Response.json({ ok: true })
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Change failed'
        const status = message.includes('forbidden') || message.includes('Invalid') ? 403 : 400
        return jsonError(message, status)
      }
    },
  })

  endpoints.push({
    path: ACCOUNT_API_PATH.link.password,
    method: 'post',
    handler: async (req) => {
      const actor = resolveActor(req)
      if (!actor) return jsonError('Unauthorized', 401)
      // Adding a password creates a new sign-in method from the session alone, so a hijacked
      // session must not be able to do it: require a recent sign-in on this session.
      const fresh = await isCurrentSessionFresh({
        api: { sessions: getAccessSuite(req.payload).sessions },
        userId: String(actor.id),
        headers: requestHeaders(req as { headers?: HeadersInit }),
      })
      if (!fresh) return reauthRequiredResponse()
      const parsed = await parseJsonBody<{ password?: string }>(req)
      if ('response' in parsed) return parsed.response
      const body = parsed.body
      const password = body?.password ?? ''
      if (!isStrongPassword(password)) {
        return jsonError(passwordPolicyMessage(), 400)
      }
      try {
        await getAccessSuite(req.payload).passwords.set({
          userId: String(actor.id),
          password,
        })
        return Response.json({ ok: true, method: ACCOUNT_LINK_METHOD.password })
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Link failed'
        return jsonError(message, 400)
      }
    },
  })

  endpoints.push({
    path: ACCOUNT_API_PATH.link.passwordReset,
    method: 'post',
    handler: async (req) => {
      const actor = resolveActor(req)
      if (!actor) return jsonError('Unauthorized', 401)
      const userId = String(actor.id)
      const input = { userId, callerId: actor.id!, channel: 'self_service' as const }
      try {
        await sendAuthenticatedPasswordEmail(req.payload, { ...input, kind: 'reset' })
        return Response.json({
          ok: true,
          method: ACCOUNT_LINK_METHOD.passwordReset,
          kind: 'reset' as const,
        })
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Send failed'
        if (message.includes('no credential')) {
          try {
            await sendAuthenticatedPasswordEmail(req.payload, { ...input, kind: 'set' })
            return Response.json({
              ok: true,
              method: ACCOUNT_LINK_METHOD.passwordReset,
              kind: 'set' as const,
            })
          } catch (setErr) {
            const setMessage = setErr instanceof Error ? setErr.message : 'Send failed'
            return jsonError(setMessage, 400)
          }
        }
        const status = message.includes('disabled') ? 404 : 400
        return jsonError(message, status)
      }
    },
  })

  return endpoints
}
