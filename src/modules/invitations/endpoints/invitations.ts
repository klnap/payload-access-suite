import type { Endpoint, Payload, PayloadHandler, PayloadRequest } from 'payload'
import type { BetterAuthInstance } from '../../../better-auth/auth-users'
import { normalizePersonName, PERSON_NAME_REQUIREMENT } from '../../../core/identity/person-name'
import { resolveUsersSlugFromPayload } from '../../../payload/collections/resolve-users-slug'
import { getAccessSuite } from '../../../payload/context/access-suite-surface'
import { getRegisteredHost } from '../../../payload/context/host-registry'
import type { RateLimitOptions } from '../../../plugin/config/types'
import { normalizeEmail } from '../../../shared/email/rendering/email'
import { parseJsonBody } from '../../../shared/http/parse-json-body'
import { API_PATH } from '../../../shared/paths/api-paths'
import type { ActorUser } from '../../rbac/index'
import {
  assertRolesAssignable,
  pluginCollectionPermission,
  requireAdminPermission,
} from '../../rbac/index'
import { applicationUserData, deniedUserDataFields } from '../../users/index'
import { findInvitePostConflict } from '../http/evaluate-invite-post-conflict'
import { INVITE_API_ERROR, inviteApiErrorResponse } from '../http/invite-api-errors'
import { jsonWithInviteFlowHeaders } from '../http/invite-flow-response-headers'
import { validateInviteAcceptPrelude } from '../services/accept/invite-accept-prelude'
import { isInvitationCeilingError } from '../services/assert-invitation-ceiling'
import { revokeInvitationForRequest } from '../services/expiry/invitation-expire-revoke'

function tooManyRequests(retryAfter?: number | null): Response {
  return jsonWithInviteFlowHeaders(
    { error: 'Too many requests' },
    { status: 429, headers: retryAfter ? { 'Retry-After': String(retryAfter) } : {} }
  )
}

/** Returns a response when a role is missing or the actor may not assign it, otherwise null. */
async function assertRoleIdsAssignable(
  req: PayloadRequest,
  roleIds: string[],
  user: ActorUser
): Promise<Response | null> {
  const roles = await req.payload.find({
    collection: 'roles',
    where: { id: { in: roleIds } },
    depth: 0,
    limit: roleIds.length,
    overrideAccess: true,
  })
  if (roles.docs.length !== roleIds.length) {
    return Response.json({ error: 'role not found' }, { status: 400 })
  }
  try {
    assertRolesAssignable(roles.docs as never, user as never)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Forbidden'
    return Response.json({ error: message }, { status: 403 })
  }
  return null
}

type GetAuth = (payload: Payload) => BetterAuthInstance

function validateInvitation(
  getAuth: GetAuth | undefined,
  sourceAddress: RateLimitOptions['sourceAddress']
): PayloadHandler {
  return async (req) => {
    const parsed = await parseJsonBody<{ token?: string }>(req)
    if ('response' in parsed) return parsed.response
    const token = parsed.body?.token
    const host = getRegisteredHost(req.payload)
    const clientAddress = sourceAddress?.(req as Request)
    if (clientAddress) {
      const clientRate = await host.consumeRateLimit({
        key: `invite-validate-src:${clientAddress}`,
        limit: 60,
        windowMs: 60 * 1000,
      })
      if (!clientRate.allowed) return tooManyRequests(clientRate.retryAfter)
    }
    // Keep a coarse global cap for database safety; the host resolver applies the client limit.
    const rate = await host.consumeRateLimit({
      key: 'invite:validate',
      limit: 3000,
      windowMs: 60 * 1000,
    })
    if (!rate.allowed) return tooManyRequests(rate.retryAfter)
    if (typeof token !== 'string' || token.length > 256 || !getAuth) {
      return jsonWithInviteFlowHeaders({ error: 'Invalid invitation' }, { status: 400 })
    }
    const result = await validateInviteAcceptPrelude(
      getRegisteredHost(req.payload),
      getAuth(req.payload),
      { token }
    )
    if ('error' in result) {
      return jsonWithInviteFlowHeaders({ error: 'Invalid invitation' }, { status: 400 })
    }
    return jsonWithInviteFlowHeaders({
      invitationId: result.prelude.invitationId,
      email: result.prelude.email,
    })
  }
}

const inviteUser: PayloadHandler = async (req) => {
  const guard = requireAdminPermission(req, 'invitations', 'create')
  if ('response' in guard) return guard.response
  const { user } = guard
  const parsed = await parseJsonBody<{
    email?: string
    firstName?: string
    lastName?: string
    roleIds?: string[]
    data?: Record<string, unknown>
  }>(req)
  if ('response' in parsed) return parsed.response
  const body = parsed.body
  if (body && Object.hasOwn(body, 'roleId')) {
    return Response.json({ error: 'roleId is unsupported; use roleIds' }, { status: 400 })
  }
  if (!body?.email?.trim()) {
    return Response.json({ error: 'email required' }, { status: 400 })
  }
  const firstName = normalizePersonName(body.firstName)
  const lastName = normalizePersonName(body.lastName)
  if (!firstName)
    return Response.json(
      { error: `firstName required: ${PERSON_NAME_REQUIREMENT}` },
      { status: 400 }
    )
  if (!lastName)
    return Response.json(
      { error: `lastName required: ${PERSON_NAME_REQUIREMENT}` },
      { status: 400 }
    )
  const roleIds = body.roleIds ?? []
  if (roleIds.length === 0) {
    return Response.json({ error: 'roleIds required' }, { status: 400 })
  }
  const email = normalizeEmail(body.email)

  const conflict = await findInvitePostConflict(req.payload, email)
  if (conflict) return conflict.response

  const roleError = await assertRoleIdsAssignable(req, roleIds, user)
  if (roleError) return roleError
  try {
    // Application data from a request is held to the user's own field-level create access.
    const usersSlug = resolveUsersSlugFromPayload(req.payload)
    const data = applicationUserData(req.payload, usersSlug, body.data)
    const denied = await deniedUserDataFields(req, usersSlug, data)
    if (denied.length > 0) {
      return Response.json({ error: `Not allowed to set: ${denied.join(', ')}` }, { status: 403 })
    }
    const result = await getAccessSuite(req.payload).users.create({
      email,
      firstName,
      lastName,
      roleIds,
      data,
    })
    const response =
      'invitationId' in result
        ? result.emailSent
          ? { ...result, invitationId: String(result.invitationId) }
          : {
              email: result.email,
              invitationId: String(result.invitationId),
              emailSent: false,
            }
        : result
    return Response.json(response, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invite failed'
    if (message.includes('live invitation')) {
      return inviteApiErrorResponse(INVITE_API_ERROR.LIVE_INVITATION_EXISTS, 409)
    }
    if (message.includes('already provisioned')) {
      return inviteApiErrorResponse(INVITE_API_ERROR.EMAIL_ALREADY_PROVISIONED, 409)
    }
    return Response.json({ error: message }, { status: 400 })
  }
}

const revokeInvitation: PayloadHandler = async (req) => {
  const guard = requireAdminPermission(req, 'invitations', 'delete')
  if ('response' in guard) return guard.response
  const parsed = await parseJsonBody<{ invitationId?: string }>(req)
  if ('response' in parsed) return parsed.response
  const body = parsed.body
  if (!body?.invitationId) {
    return Response.json({ error: 'invitationId required' }, { status: 400 })
  }
  try {
    // The role ceiling is enforced inside revokeInvitation (shared with REST DELETE).
    const result = await revokeInvitationForRequest(req, body.invitationId)
    return Response.json(result)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Revoke failed'
    const status = isInvitationCeilingError(err) ? 403 : 400
    return Response.json({ error: message }, { status })
  }
}

const resendInvitation: PayloadHandler = async (req) => {
  const guard = requireAdminPermission(req, 'invitations', 'update')
  if ('response' in guard) return guard.response
  const { user } = guard
  const parsed = await parseJsonBody<{ invitationId?: string; sendEmail?: boolean }>(req)
  if ('response' in parsed) return parsed.response
  const body = parsed.body
  if (!body?.invitationId) {
    return Response.json({ error: 'invitationId required' }, { status: 400 })
  }
  // A link-only resend returns a live bearer token, so it needs the create right too.
  if (body.sendEmail === false && !pluginCollectionPermission(user, 'invitations', 'create')) {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }
  try {
    const inv = (await req.payload.findByID({
      collection: 'invitations',
      id: body.invitationId,
      depth: 0,
      overrideAccess: true,
    })) as {
      userId?: string
      email?: string
      status?: string
      authorizedRoleIds?: string[]
    } | null
    if (!inv?.email) {
      return Response.json({ error: 'Invitation not found' }, { status: 404 })
    }
    if (inv.status !== 'pending' && inv.status !== 'expired') {
      return Response.json(
        { error: 'Only pending or expired invitations can be renewed' },
        { status: 400 }
      )
    }
    // Email resend works for pending and expired invitations (a missed invite is the common case).
    // The old token stops working as soon as a new one is issued.
    const sendEmail = body.sendEmail !== false
    const roleIds = Array.isArray(inv.authorizedRoleIds) ? inv.authorizedRoleIds.map(String) : []
    if (roleIds.length === 0) {
      return Response.json({ error: 'Invitation missing roles' }, { status: 400 })
    }
    const roleError = await assertRoleIdsAssignable(req, roleIds, user)
    if (roleError) return roleError
    const result = await getAccessSuite(req.payload).invitations.issue({
      userId: inv.userId ? String(inv.userId) : undefined,
      email: String(inv.email),
      roleIds,
      reason: 'resend',
      sendEmail,
      invitationId: body.invitationId,
    })
    // The live token goes to the invitee's mailbox only. The link is returned only for a
    // link-only resend, which already required invitations.create above.
    if (sendEmail) {
      if (!result.emailSent) {
        // Nothing reached the invitee, and the caller must not get the link without the link path.
        return Response.json(
          { error: 'The invitation email could not be sent. Try again.' },
          { status: 502 }
        )
      }
      return Response.json(
        {
          invitationId: String(result.invitationId),
          expiresAt: result.expiresAt,
          emailSent: true,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      )
    }
    return Response.json(
      {
        invitationId: String(result.invitationId),
        expiresAt: result.expiresAt,
        inviteUrl: result.inviteUrl,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Resend failed'
    return Response.json({ error: message }, { status: 400 })
  }
}

export function createInvitationEndpoints(
  getAuth?: GetAuth,
  sourceAddress?: RateLimitOptions['sourceAddress']
): Endpoint[] {
  return [
    {
      path: API_PATH.invitations.validate,
      method: 'post',
      handler: validateInvitation(getAuth, sourceAddress),
    },
    {
      path: API_PATH.invitations.invite,
      method: 'post',
      handler: inviteUser,
    },
    {
      path: API_PATH.invitations.revoke,
      method: 'post',
      handler: revokeInvitation,
    },
    {
      path: API_PATH.invitations.resend,
      method: 'post',
      handler: resendInvitation,
    },
  ]
}
