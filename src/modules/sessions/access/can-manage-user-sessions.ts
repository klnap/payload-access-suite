import type { Payload } from 'payload'
import {
  canAccessAdmin,
  canManageTargetCredentials,
  pluginCollectionPermission,
} from '../../rbac/index'

type AdminUser = Parameters<typeof canAccessAdmin>[0]

type TargetUserDoc = {
  id?: string | number
  roles?: unknown
  isActive?: boolean
  type?: string
}

export function canListUserSessions(args: {
  actor: AdminUser | null | undefined
  targetUserId: string
  usersCollectionSlug: string
  /**
   * Target user doc for ceiling checks when managing someone else's sessions.
   * Required for other-user access — without it, other-user listing is denied.
   */
  target?: TargetUserDoc | null
}): boolean {
  const { actor, targetUserId, usersCollectionSlug } = args
  if (!actor || !canAccessAdmin(actor)) return false
  const actorId = String((actor as { id?: string | number }).id ?? '')
  if (!actorId) return false
  if (actorId === targetUserId) return true
  if (!pluginCollectionPermission(actor, usersCollectionSlug, 'update')) return false
  if (args.target === undefined) return false
  return canManageTargetCredentials(actor as never, args.target)
}

/**
 * Trusted target for session access checks: read from the database with roles populated.
 * Never use request-shaped data (e.g. depth-0 `siblingData`, whose roles are bare ids and
 * would make every account look roleless). No `req` is passed on purpose: this nested
 * `users` read must not re-enter document enrichment hooks bound to the outer request.
 */
async function loadSessionAccessTarget(
  payload: Payload,
  usersCollectionSlug: string,
  targetUserId: string
): Promise<TargetUserDoc | null> {
  try {
    return (await payload.findByID({
      collection: usersCollectionSlug as never,
      id: targetUserId,
      depth: 1,
      overrideAccess: true,
    })) as TargetUserDoc
  } catch {
    return null
  }
}

/**
 * Shared authorization for listing or revoking a user's sessions by target id.
 * Self is allowed; other users require users.update, the caller ceiling, and SuperAdmin for
 * SuperAdmin or roleless targets. A missing target is denied.
 */
export async function canManageUserSessionsById(args: {
  payload: Payload
  actor: AdminUser | null | undefined
  targetUserId: string
  usersCollectionSlug: string
}): Promise<boolean> {
  const { payload, actor, targetUserId, usersCollectionSlug } = args
  const actorId = String((actor as { id?: string | number } | null | undefined)?.id ?? '')
  if (actorId && actorId === targetUserId) {
    return canListUserSessions({ actor, targetUserId, usersCollectionSlug })
  }
  const target = await loadSessionAccessTarget(payload, usersCollectionSlug, targetUserId)
  return canListUserSessions({ actor, targetUserId, usersCollectionSlug, target })
}
