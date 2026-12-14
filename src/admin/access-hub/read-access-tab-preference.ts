import type { Payload } from 'payload'
import { ACCESS_TAB_PREF_KEY, type AccessTab, isAccessTab } from '../../shared/paths/access-paths'

const DEFAULT_TAB: AccessTab = 'users'

export async function readAccessTabPreference(
  payload: Payload,
  user: { id: string | number; collection: string }
): Promise<AccessTab> {
  try {
    // Reads the signed-in user's own preference. Access is enforced (Payload's
    // preferences collection limits reads to the requesting user), not bypassed.
    const found = await payload.find({
      collection: 'payload-preferences',
      depth: 0,
      limit: 1,
      overrideAccess: false,
      user: user as never,
      sort: '-updatedAt',
      where: {
        and: [
          { key: { equals: ACCESS_TAB_PREF_KEY } },
          { 'user.relationTo': { equals: user.collection } },
          { 'user.value': { equals: user.id } },
        ],
      },
    })
    const value = found.docs[0]?.value
    if (isAccessTab(value)) return value
  } catch {
    // preference optional
  }
  return DEFAULT_TAB
}
