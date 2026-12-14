import type { PayloadRequest } from 'payload'

export type UserLike = {
  id?: string | number
  isActive?: boolean
  roles?: unknown
  collection?: string
  authChannel?: unknown
  _strategy?: string
}

/** Re-read authorization-bearing user state at a mutation boundary, not from the auth snapshot. */
export async function loadCurrentUserActor(
  req: PayloadRequest,
  usersSlug: string
): Promise<UserLike | null | undefined> {
  const caller = req.user as
    | ({ id?: string | number; collection?: string } & Record<string, unknown>)
    | null
    | undefined
  if (!caller || caller.collection !== usersSlug || caller.id == null) {
    return caller as UserLike | null | undefined
  }
  try {
    const fresh = (await req.payload.findByID({
      collection: usersSlug,
      id: String(caller.id),
      depth: 1,
      overrideAccess: true,
      req,
    })) as UserLike | null
    if (!fresh) return null
    return {
      ...fresh,
      collection: usersSlug,
      authChannel: caller.authChannel,
      _strategy: typeof caller._strategy === 'string' ? caller._strategy : undefined,
    }
  } catch {
    return null
  }
}
