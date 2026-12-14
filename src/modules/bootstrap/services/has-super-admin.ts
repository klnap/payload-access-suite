import type { Payload } from 'payload'
import { resolveUsersSlugFromPayload } from '../../../payload/collections/resolve-users-slug'
import { findSuperAdminRole } from './ensure-super-admin-role'
import { isSchemaMissingError } from './schema-missing'

export async function hasSuperAdmin(
  payload: Payload,
  usersSlug = resolveUsersSlugFromPayload(payload)
): Promise<boolean> {
  try {
    const role = await findSuperAdminRole(payload)
    if (!role) return false
    const { docs } = await payload.find({
      collection: usersSlug,
      where: {
        and: [
          { roles: { contains: role.id } },
          { isActive: { equals: true } },
          { provisioningStatus: { equals: 'none' } },
        ],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    return docs.length > 0
  } catch (error) {
    if (isSchemaMissingError(error)) return false
    throw error
  }
}
