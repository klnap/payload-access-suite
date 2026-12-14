import type { PayloadRequest } from 'payload'
import { loadCurrentUserActor } from '../../../payload/context/current-user-actor'
import { canAccessAdmin, pluginCollectionPermission } from './can'

export type ActorUser = { id?: string | number; type?: string }

/** Admin-only gate: 401 without a user, 403 without admin access or the collection permission. */
export function requireAdminPermission(
  req: PayloadRequest,
  collection: string,
  op: Parameters<typeof pluginCollectionPermission>[2]
): { user: ActorUser } | { response: Response } {
  const user = req.user as ActorUser | null | undefined
  if (!user?.id) return { response: Response.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (!canAccessAdmin(user)) {
    return { response: Response.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  if (!pluginCollectionPermission(user, collection, op)) {
    return { response: Response.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  return { user }
}

export const resolveActor = (req: { user?: { id?: string | number; type?: string } | null }) => {
  const user = req.user
  if (!user?.id || !canAccessAdmin(user)) return null
  return user
}

/** Re-read authorization-bearing human state after request parsing and before a privileged action. */
export async function resolveCurrentActor(req: PayloadRequest, usersSlug: string) {
  const actor = resolveActor(req)
  if (!actor) return null
  const current = await loadCurrentUserActor(req, usersSlug)
  return current && canAccessAdmin(current as never) ? current : null
}
