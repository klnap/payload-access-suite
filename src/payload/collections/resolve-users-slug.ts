import type { CollectionConfig, Payload } from 'payload'

type AdminUserSource = { admin?: { user?: string | CollectionConfig } }

/** Payload's native Admin user collection is the canonical Access Suite identity collection. */
export function resolveUsersSlug(incoming: AdminUserSource): string {
  const adminUser = incoming.admin?.user
  if (typeof adminUser === 'string' && adminUser.length > 0) {
    return adminUser
  }
  if (adminUser && typeof adminUser === 'object' && typeof adminUser.slug === 'string') {
    return adminUser.slug
  }

  return 'users'
}

/** Runtime users collection slug from an initialized Payload instance. */
export function resolveUsersSlugFromPayload(payload: Payload): string {
  return resolveUsersSlug(payload.config ?? {})
}
