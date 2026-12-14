import type { AuthStrategy, AuthStrategyResult, Payload } from 'payload'
import { resolveUsersSlugFromPayload } from '../payload/collections/resolve-users-slug'
import { normalizeEmail } from '../shared/email/rendering/email'
import { authStoreSlug } from './persistence/payload/auth-store-collections'
import { BA_ADMIN_SESSION_CHANNEL } from './security/admin-session'

type AuthLike = {
  api: {
    getSession: (args: { headers: Headers; query?: Record<string, boolean> }) => Promise<{
      session: { id: string; userId: string } | null
      user: { id: string; email: string; name?: string } | null
    } | null>
  }
}

/** Payload copies `serverURL` into the allowlist verbatim; compare origins, not spellings of them. */
function normalizeOrigin(value: string): string {
  try {
    // A scheme-less entry such as `localhost:3000` parses to the opaque origin "null": never let it stand for `Origin: null`.
    const origin = new URL(value).origin
    if (origin !== 'null') return origin
  } catch {
    // Not a URL: compare the plain spelling below.
  }
  return value.trim().toLowerCase().replace(/\/+$/, '')
}

export function createBetterAuthStrategy(args: {
  getAuth: (payload: Payload) => AuthLike
}): AuthStrategy {
  return {
    name: 'better-auth',
    authenticate: async ({ payload, headers }) => {
      const hdrs = headers instanceof Headers ? headers : new Headers(headers as HeadersInit)
      const usersSlug = resolveUsersSlugFromPayload(payload)

      // Payload applies its csrf allowlist only to its own payload-token cookie. Hold the Better Auth session cookie
      // to the same rule: a browser request that carries cookies from an origin outside the allowlist authenticates
      // nobody, whatever other headers it sends. Requests without cookies carry no ambient credential.
      const origin = hdrs.get('origin')
      const csrf = (payload.config as { csrf?: string[] } | undefined)?.csrf ?? []
      if (origin && hdrs.has('cookie') && csrf.length > 0) {
        const allowed = new Set(csrf.map(normalizeOrigin))
        if (!allowed.has(normalizeOrigin(origin))) return { user: null }
      }

      try {
        const auth = args.getAuth(payload)
        const session = await auth.api.getSession({
          headers: hdrs,
          query: { disableRefresh: true, disableCookieCache: true },
        })
        if (!session?.user?.id) {
          return { user: null }
        }

        // find depth 0 — avoid populate findByID NotFound on stale/orphan relations
        const found = await payload.find({
          collection: usersSlug,
          where: { id: { equals: session.user.id } },
          limit: 1,
          pagination: false,
          depth: 0,
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            isActive: true,
            provisioningStatus: true,
            pasSessionGeneration: true,
            roles: true,
          },
          showHiddenFields: true,
          overrideAccess: true,
        })
        const user = found.docs[0] as {
          id: string
          email?: string
          firstName?: string
          lastName?: string
          isActive?: boolean
          provisioningStatus?: string
          pasSessionGeneration?: string | null
          roles?: unknown
        } | null
        if (user?.isActive !== true) {
          return { user: null }
        }
        if (user.provisioningStatus !== 'none') {
          return { user: null }
        }
        if (!user.pasSessionGeneration || !session.session?.id) return { user: null }
        const storedSession = (await payload.findByID({
          collection: authStoreSlug('session') as never,
          id: session.session.id,
          depth: 0,
          overrideAccess: true,
          showHiddenFields: true,
          select: { pasSessionGeneration: true },
        })) as { pasSessionGeneration?: string | null } | null
        if (storedSession?.pasSessionGeneration !== user.pasSessionGeneration) {
          return { user: null }
        }

        // roles needed for canAccessAdmin / isSuperAdmin — load separately, never throw
        const roleIds = Array.isArray(user.roles)
          ? user.roles.flatMap((r) => {
              if (r == null) return []
              if (typeof r === 'string' || typeof r === 'number') {
                return [String(r)]
              }
              if (typeof r === 'object' && 'id' in r && r.id != null) {
                return [String((r as { id: unknown }).id)]
              }
              return []
            })
          : []
        const roles =
          roleIds.length === 0
            ? []
            : (
                await payload.find({
                  collection: 'roles',
                  where: { id: { in: roleIds } },
                  limit: roleIds.length,
                  pagination: false,
                  depth: 0,
                  overrideAccess: true,
                  select: {
                    id: true,
                    name: true,
                    pasSystemRole: true,
                    permissions: true,
                  },
                })
              ).docs

        const baEmail = normalizeEmail(session.user.email)
        const payloadEmail = normalizeEmail(String(user.email ?? ''))
        if (baEmail !== payloadEmail) {
          return { user: null }
        }

        const { pasSessionGeneration: _pasSessionGeneration, ...safeUser } = user

        return {
          user: {
            ...safeUser,
            roles,
            collection: usersSlug,
            _strategy: 'better-auth',
            authChannel: BA_ADMIN_SESSION_CHANNEL,
            firstName: String(user.firstName ?? ''),
            lastName: String(user.lastName ?? ''),
            email: payloadEmail,
          } as AuthStrategyResult['user'],
        }
      } catch {
        // Stale cookie / missing user / BA probe fail → anonymous. Not an app error.
        return { user: null }
      }
    },
  }
}
