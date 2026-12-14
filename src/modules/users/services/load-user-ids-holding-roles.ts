import type { PayloadRequest } from 'payload'

/**
 * Ids of users holding at least one of `roleIds`. A `roles` `in` filter matches a user when any of
 * its role rows matches, so a SuperAdmin holder with an allowed role is still returned.
 */
export async function loadUserIdsHoldingRoles(
  req: PayloadRequest,
  usersSlug: string,
  roleIds: readonly string[]
): Promise<string[]> {
  if (roleIds.length === 0) return []
  const { docs } = await req.payload.find({
    collection: usersSlug,
    where: { roles: { in: [...roleIds] } },
    select: { id: true },
    depth: 0,
    pagination: false,
    overrideAccess: true,
    req,
  })
  return [...new Set(docs.map((doc) => String(doc.id)))]
}
