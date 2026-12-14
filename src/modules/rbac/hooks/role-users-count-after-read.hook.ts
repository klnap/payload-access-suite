import type { FieldHook } from 'payload'
import { resolveUsersSlugFromPayload } from '../../../payload/collections/resolve-users-slug'

const CTX_KEY = 'pasRoleUserCounts'

/** Caches one count per role for the request: the roles list reads this field once per row. */
export const roleUsersCountAfterRead: FieldHook = async ({ data, req }) => {
  const id = data?.id
  if (id == null) return 0

  const ctx = req.context as Record<string, unknown>
  let cache = ctx[CTX_KEY] as Map<string, number> | undefined
  if (!cache) {
    cache = new Map()
    req.context = { ...ctx, [CTX_KEY]: cache }
  }
  const key = String(id)
  let count = cache.get(key)
  if (count === undefined) {
    const { totalDocs } = await req.payload.count({
      collection: resolveUsersSlugFromPayload(req.payload),
      where: { roles: { equals: id } },
      overrideAccess: true,
      req,
    })
    count = totalDocs
    cache.set(key, count)
  }
  return count
}
