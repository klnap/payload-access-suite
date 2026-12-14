import type { Payload, PayloadRequest } from 'payload'
import { resolveUsersSlugFromPayload } from '../../../payload/collections/resolve-users-slug'
import type { UserLike } from '../../../payload/context/current-user-actor'
import { assertRolesAssignable, canAccessAdmin, pluginCollectionPermission } from '../../rbac/index'

/** Raised when an actor may not manage an invitation for roles outside their ceiling. */
export class InvitationCeilingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvitationCeilingError'
  }
}

export function isInvitationCeilingError(err: unknown): err is InvitationCeilingError {
  // `name` fallback: bundlers can load this module twice, breaking `instanceof`.
  return (
    err instanceof InvitationCeilingError ||
    (err instanceof Error && err.name === 'InvitationCeilingError')
  )
}

/** Refresh caller permissions from storage and retain the verified request's auth channel. */
export async function loadInvitationRevoker(req: PayloadRequest) {
  const { payload, user } = req
  if (!user?.id || !canAccessAdmin(user)) throw new InvitationCeilingError('Forbidden')
  const caller = (await payload.findByID({
    collection: resolveUsersSlugFromPayload(payload),
    id: user.id,
    depth: 1,
    overrideAccess: true,
    disableErrors: true,
  })) as (UserLike & { id: string | number }) | null
  const current = caller && {
    ...caller,
    authChannel: (user as { authChannel?: unknown }).authChannel,
  }
  if (
    !current ||
    !canAccessAdmin(current as never) ||
    !pluginCollectionPermission(current as never, 'invitations', 'delete')
  ) {
    throw new InvitationCeilingError('Forbidden')
  }
  return current
}

export async function assertInvitationCeiling(args: {
  payload: Payload
  caller: unknown
  authorizedRoleIds: unknown
}): Promise<void> {
  const { payload, caller } = args
  const roleIds = Array.isArray(args.authorizedRoleIds)
    ? [...new Set(args.authorizedRoleIds.map(String))]
    : []
  if (roleIds.length === 0) return

  const roles = await payload.find({
    collection: 'roles' as never,
    where: { id: { in: roleIds } },
    depth: 0,
    limit: roleIds.length,
    pagination: false,
    overrideAccess: true,
  })
  try {
    if (roles.docs.length !== roleIds.length) throw new Error('Forbidden')
    assertRolesAssignable(roles.docs as never, caller as never)
  } catch (err) {
    throw new InvitationCeilingError(err instanceof Error ? err.message : 'Forbidden')
  }
}
