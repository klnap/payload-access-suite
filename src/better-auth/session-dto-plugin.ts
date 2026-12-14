import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware, isAPIError } from 'better-auth/api'
import { personDisplayName } from '../core/identity/person-name'
import { resolveUsersSlugFromPayload } from '../payload/collections/resolve-users-slug'
import { hostPayload } from '../payload/context/payload-host'
import type { HostRuntimeDeps } from '../plugin/runtime/types'
import { normalizeEmail } from '../shared/email/rendering/email'
import { bindSessionGeneration, bindTrustDeviceExpiry } from './auth-request-forward'
import { authStoreSlug } from './persistence/payload/auth-store-collections'

const INVALID_CREDS = {
  code: 'INVALID_EMAIL_OR_PASSWORD',
  message: 'Invalid email or password',
} as const

/** Session DTO + inactive sign-in gate (WARN, not BA ERROR "Failed to create session"). */
export function sessionDtoPlugin(host: HostRuntimeDeps): BetterAuthPlugin {
  return {
    id: 'payload-access-suite-session-dto',
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === '/sign-in/email' || ctx.path === '/sign-in/email/',
          handler: createAuthMiddleware(async (ctx) => {
            const email = (ctx.body as { email?: unknown } | undefined)?.email
            if (typeof email !== 'string' || !email.trim()) return
            try {
              const payload = await hostPayload(host)
              const usersSlug = resolveUsersSlugFromPayload(payload)
              const found = await payload.find({
                collection: usersSlug,
                where: { email: { equals: normalizeEmail(email) } },
                limit: 1,
                depth: 0,
                overrideAccess: true,
                showHiddenFields: true,
                select: {
                  id: true,
                  isActive: true,
                  pasSessionGeneration: true,
                },
              })
              const user = found.docs[0] as
                | { id?: string | number; isActive?: boolean; pasSessionGeneration?: string | null }
                | undefined
              if (user?.id != null && typeof user.pasSessionGeneration === 'string') {
                const userId = String(user.id)
                const trustDeviceCookie = ctx.context.createAuthCookie('trust_device')
                const trustDeviceValue = await ctx.getSignedCookie(
                  trustDeviceCookie.name,
                  ctx.context.secret
                )
                const trustDeviceIdentifier =
                  typeof trustDeviceValue === 'string'
                    ? trustDeviceValue.slice(trustDeviceValue.lastIndexOf('!') + 1)
                    : ''
                if (trustDeviceIdentifier.startsWith('trust-device-')) {
                  const internalAdapter = ctx.context.internalAdapter as unknown as {
                    findVerificationValue: (identifier: string) => Promise<{
                      value: string
                      expiresAt?: Date
                      pasSessionGeneration?: string | null
                    } | null>
                    deleteVerificationByIdentifier: (identifier: string) => Promise<void>
                  }
                  const trustDevice =
                    await internalAdapter.findVerificationValue(trustDeviceIdentifier)
                  if (
                    trustDevice &&
                    (trustDevice.value !== userId ||
                      trustDevice.pasSessionGeneration !== user.pasSessionGeneration)
                  ) {
                    // Better Auth trusts the verification row by user ID alone. Remove stale
                    // credentials before its sign-in after-hook can use them to skip OTP.
                    await internalAdapter.deleteVerificationByIdentifier(trustDeviceIdentifier)
                  } else if (
                    trustDevice?.expiresAt instanceof Date &&
                    ctx.request instanceof Request
                  ) {
                    bindTrustDeviceExpiry(ctx.request, trustDevice.expiresAt)
                  }
                }
              }
              if (ctx.request instanceof Request) {
                bindSessionGeneration(
                  ctx.request,
                  user?.id != null && typeof user.pasSessionGeneration === 'string'
                    ? { userId: String(user.id), generation: user.pasSessionGeneration }
                    : { denied: true }
                )
              }
              if (user && user.isActive === false) {
                // Same severity as BA "Invalid password"
                ctx.context.logger.warn('Inactive user')
                throw APIError.from('UNAUTHORIZED', INVALID_CREDS)
              }
            } catch (err) {
              if (ctx.request instanceof Request) {
                bindSessionGeneration(ctx.request, { denied: true })
              }
              if (isAPIError(err)) throw err
              // infra — let sign-in continue; session hook still gates
            }
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => ctx.path === '/get-session' || ctx.path === '/get-session/',
          handler: createAuthMiddleware(async (ctx) => {
            // BA stores endpoint result on ctx.context.returned
            const returned = (ctx.context as { returned?: unknown }).returned as
              | {
                  session?: { id?: unknown; userId?: unknown } | null
                  user?: { id: string; email?: string; name?: string }
                }
              | null
              | undefined
            if (!returned?.user?.id) return
            try {
              const payload = await hostPayload(host)
              const usersSlug = resolveUsersSlugFromPayload(payload)
              const found = await payload.find({
                collection: usersSlug,
                where: { id: { equals: returned.user.id } },
                limit: 1,
                pagination: false,
                depth: 0,
                overrideAccess: true,
                showHiddenFields: true,
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  email: true,
                  isActive: true,
                  provisioningStatus: true,
                  pasSessionGeneration: true,
                },
              })
              const user = found.docs[0] as
                | {
                    firstName?: string
                    lastName?: string
                    email?: string
                    isActive?: boolean
                    provisioningStatus?: string
                    pasSessionGeneration?: string | null
                  }
                | undefined
              const sessionId = returned.session?.id
              if (
                !user ||
                user.isActive === false ||
                user.provisioningStatus !== 'none' ||
                typeof user.pasSessionGeneration !== 'string' ||
                (typeof sessionId !== 'string' && typeof sessionId !== 'number') ||
                String(returned.session?.userId) !== returned.user.id
              ) {
                return ctx.json(null)
              }
              const storedSession = (await payload.findByID({
                collection: authStoreSlug('session'),
                id: String(sessionId),
                depth: 0,
                overrideAccess: true,
                showHiddenFields: true,
                select: { userId: true, pasSessionGeneration: true },
              })) as { userId?: string | number; pasSessionGeneration?: string | null } | null
              if (
                !storedSession ||
                String(storedSession.userId) !== returned.user.id ||
                storedSession.pasSessionGeneration !== user.pasSessionGeneration
              ) {
                return ctx.json(null)
              }
              returned.user.name = personDisplayName(user)
              returned.user.email = normalizeEmail(String(user.email ?? ''))
            } catch {
              // Session status is not authoritative when its current generation cannot be checked.
              return ctx.json(null)
            }
          }),
        },
      ],
    },
  }
}
