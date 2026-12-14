import type { AuthUsersFacade } from '../../../../../better-auth/auth-users'
import { hostPayload } from '../../../../../payload/context/payload-host'
import type { HostRuntimeDeps } from '../../../../../plugin/runtime/types'
import { normalizeEmail } from '../../../../../shared/email/rendering/email'
import { adminAbsoluteUrl } from '../../../../../shared/paths/admin-absolute-url'

type AuthAccountsReader = {
  $context: Promise<{
    internalAdapter: {
      findAccounts: (userId: string) => Promise<Array<{ providerId?: string }>>
    }
  }>
}

export type PasswordEmailUser = {
  id: string
  email: string
}

/** Validate an explicit destination before creating a bearer credential. */
export function resolvePasswordEmailRedirect(
  host: HostRuntimeDeps,
  flow: 'reset' | 'set',
  redirectTo?: string
): string {
  if (redirectTo === undefined) {
    return adminAbsoluteUrl(
      host.baseURL,
      host.adminRoute,
      flow === 'reset' ? '/reset-password' : '/set-password'
    )
  }
  const destination = URL.parse(redirectTo)
  if (
    !destination ||
    (destination.protocol !== 'https:' && destination.protocol !== 'http:') ||
    destination.username ||
    destination.password ||
    ![host.baseURL, ...host.trustedOrigins].some(
      (origin) => URL.parse(origin)?.origin === destination.origin
    )
  ) {
    throw new Error('password email redirectTo must be an absolute URL on a trusted origin')
  }
  return destination.href
}

/** Email link to a reset or set-password page: the one-time token travels as the `token` query parameter. */
export function passwordTokenLink(pageUrl: string, token: string): string {
  const link = new URL(pageUrl)
  link.searchParams.set('token', token)
  return link.href
}

export async function userHasCredentialAccount(
  facade: AuthUsersFacade,
  auth: AuthAccountsReader,
  userId: string
): Promise<boolean> {
  if (await facade.findCredentialAccount(userId)) return true
  const ctx = await auth.$context
  const accounts = await ctx.internalAdapter.findAccounts(userId)
  return accounts.some((row) => row.providerId === 'credential')
}

export async function loadActiveUserForPasswordEmail(
  host: HostRuntimeDeps,
  userId: string
): Promise<PasswordEmailUser> {
  const payload = await hostPayload(host)
  const usersSlug =
    (typeof payload.config.admin?.user === 'string' && payload.config.admin.user) || 'users'
  const user = (await payload.findByID({
    collection: usersSlug,
    id: userId,
    depth: 0,
    overrideAccess: true,
  })) as {
    email?: string
    isActive?: boolean
    provisioningStatus?: string
  } | null

  if (!user?.email) throw new Error('user not found')
  if (user.provisioningStatus && user.provisioningStatus !== 'none') {
    throw new Error('user provisioning in progress')
  }
  if (user.isActive === false) throw new Error('inactive user')

  return {
    id: userId,
    email: normalizeEmail(String(user.email)),
  }
}

export async function findActiveUserIdByEmail(
  host: HostRuntimeDeps,
  email: string
): Promise<string | null> {
  const payload = await hostPayload(host)
  const usersSlug =
    (typeof payload.config.admin?.user === 'string' && payload.config.admin.user) || 'users'
  const normalized = normalizeEmail(email)
  const found = await payload.find({
    collection: usersSlug,
    where: { email: { equals: normalized } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  const doc = found.docs[0] as
    | {
        id?: string | number
        isActive?: boolean
        provisioningStatus?: string
      }
    | undefined
  if (!doc?.id) return null
  if (doc.isActive === false) return null
  if (doc.provisioningStatus && doc.provisioningStatus !== 'none') return null
  return String(doc.id)
}
