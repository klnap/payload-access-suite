import { APIError } from 'better-auth/api'
import { and, eq, isNull } from 'drizzle-orm'
import { newId } from '../core/identity/ids'
import { payloadDrizzle, payloadTable } from '../database/postgres/drizzle-access'
import { resolveUsersSlugFromPayload } from '../payload/collections/resolve-users-slug'
import { getInternalOperation } from '../payload/context/operation-als'
import type { HostRuntimeDeps } from '../plugin/runtime/types'
import { getSessionGenerationBinding, getTrustDeviceExpiry } from './auth-request-forward'
import { isBetterAuthManagedVerification } from './security/verification-allow'

/** Deny session create. Prefer throw (skips BA ERROR); false = abort → remap logger. */
function denySession(logger?: { warn: (message: string) => void }): never {
  logger?.warn('Inactive user')
  throw APIError.from('UNAUTHORIZED', {
    code: 'INVALID_EMAIL_OR_PASSWORD',
    message: 'Invalid email or password',
  })
}

type HookCtx = {
  host: HostRuntimeDeps
}

const IDENTITY_FIELDS = new Set(['providerId', 'accountId', 'userId'])

export function buildDatabaseHooks(ctx: HookCtx) {
  return {
    user: {
      update: {
        before: async (data: Record<string, unknown>) => {
          const keys = Object.keys(data).filter((k) => data[k] !== undefined)
          if (
            !getInternalOperation() &&
            keys.length > 0 &&
            keys.every(
              (k) =>
                k === 'emailVerified' ||
                k === 'updatedAt' ||
                // Turning 2FA on is allowed; turning it off is internal-only.
                (k === 'twoFactorEnabled' && data.twoFactorEnabled === true)
            )
          ) {
            return { data }
          }
          return false as const // DENY ALL — Payload is profile SoT
        },
      },
      delete: {
        before: async (_data: unknown) => {
          const op = getInternalOperation()
          if (
            op?.kind === 'USER_DELETE' ||
            op?.kind === 'RECONCILE_REPAIR' ||
            op?.kind === 'BOOTSTRAP'
          ) {
            return
          }
          return false as const
        },
      },
    },
    session: {
      create: {
        before: async (
          session: Record<string, unknown>,
          endpointCtx?: {
            request?: Request
            context?: {
              logger?: { warn: (m: string) => void }
              session?: {
                session?: { userId?: string; pasSessionGeneration?: string | null } | null
              } | null
            }
          }
        ) => {
          const userId = String(session.userId ?? '')
          const log = endpointCtx?.context?.logger
          if (!userId) denySession(log)
          const binding = getSessionGenerationBinding(endpointCtx?.request)
          if (binding && ('denied' in binding || binding.userId !== userId)) denySession(log)
          const payload = await ctx.host.getPayload()
          const usersSlug = resolveUsersSlugFromPayload(payload)
          const found = await payload.find({
            collection: usersSlug,
            where: { id: { equals: userId } },
            limit: 1,
            depth: 0,
            overrideAccess: true,
            showHiddenFields: true,
            select: {
              id: true,
              isActive: true,
              provisioningStatus: true,
              pasSessionGeneration: true,
            },
          })
          let user = found.docs[0] as
            | {
                isActive?: boolean
                provisioningStatus?: string
                pasSessionGeneration?: string | null
              }
            | undefined
          if (!user) denySession(log)

          // One-time migration for users created before session generations existed. The
          // conditional write cannot overwrite a generation installed by concurrent deactivation.
          if (!user.pasSessionGeneration) {
            const table = payloadTable(payload, usersSlug)
            const initialized = await payloadDrizzle(payload)
              .update(table)
              .set({ pasSessionGeneration: newId() })
              .where(
                and(eq(table.id as never, userId), isNull(table.pasSessionGeneration as never))
              )
              .returning({ pasSessionGeneration: table.pasSessionGeneration })
            const refreshed = await payload.find({
              collection: usersSlug,
              where: { id: { equals: userId } },
              limit: 1,
              depth: 0,
              overrideAccess: true,
              showHiddenFields: true,
              select: {
                id: true,
                isActive: true,
                provisioningStatus: true,
                pasSessionGeneration: true,
              },
            })
            user = refreshed.docs[0] as typeof user
            if (!user) denySession(log)
            if (!initialized.length && !user.pasSessionGeneration) denySession(log)
          }

          if (user.isActive === false) denySession(log)

          if (user.provisioningStatus !== 'none') {
            denySession(log)
          }
          if (!user.pasSessionGeneration) denySession(log)
          const priorSession = endpointCtx?.context?.session?.session
          const expectedGeneration =
            binding && !('denied' in binding)
              ? binding.generation
              : priorSession?.userId === userId && priorSession.pasSessionGeneration
                ? priorSession.pasSessionGeneration
                : user.pasSessionGeneration
          if (expectedGeneration !== user.pasSessionGeneration) denySession(log)
          return { data: { ...session, pasSessionGeneration: expectedGeneration } }
        },
      },
      update: {
        before: async (data: Record<string, unknown>) => {
          const keys = Object.keys(data).filter((k) => data[k] !== undefined)
          for (const k of keys) {
            if (k !== 'expiresAt' && k !== 'updatedAt') return false as const
          }
          return { data }
        },
      },
    },
    account: {
      create: {
        before: async (account: Record<string, unknown>) => {
          const op = getInternalOperation()
          const providerId = String(account.providerId ?? '')

          if (providerId === 'credential') {
            if (
              op?.kind === 'INVITATION_ACCEPT_PROVISION' ||
              op?.kind === 'SET_PASSWORD' ||
              op?.kind === 'BOOTSTRAP'
            ) {
              const provisioningOperationId = op.provisioningOperationId ?? newId()
              return {
                data: {
                  ...account,
                  pasProvisioningId: provisioningOperationId,
                },
              }
            }
            // generic reset must not create first credential for zero-account invitees
            if (op?.kind === 'GENERIC_RESET') {
              return false as const
            }
            return false as const
          }

          return false as const
        },
        after: async () => {
          // audit only — invitation transitions happen in session gate / services
        },
      },
      update: {
        before: async (data: Record<string, unknown>) => {
          const op = getInternalOperation()
          const kind = op?.kind
          for (const k of Object.keys(data)) {
            if (IDENTITY_FIELDS.has(k)) return false as const
            if (k === 'pasProvisioningId') return false as const
          }
          if (kind === 'INVITATION_ACCEPT_PROVISION') return false as const
          if (kind === 'GENERIC_RESET' || kind === 'CHANGE_PASSWORD') {
            const keys = Object.keys(data).filter((k) => data[k] !== undefined)
            if (keys.every((k) => k === 'password' || k === 'updatedAt')) {
              return { data }
            }
            return false as const
          }
          return false as const
        },
      },
      delete: {
        before: async () => {
          const op = getInternalOperation()
          if (
            op?.kind === 'USER_DELETE' ||
            op?.kind === 'RECONCILE_REPAIR' ||
            op?.kind === 'CREDENTIAL_COMPENSATION'
          ) {
            return
          }
          return false as const
        },
      },
    },
    verification: {
      create: {
        before: async (
          data: Record<string, unknown>,
          endpointCtx?: { request?: Request | null } | null
        ) => {
          const op = getInternalOperation()
          const identifier = String(data.identifier ?? '')
          const requiresGenerationBinding =
            (identifier.startsWith('2fa-') && !identifier.startsWith('2fa-attempts-')) ||
            identifier.startsWith('trust-device-')
          if (requiresGenerationBinding) {
            const binding = getSessionGenerationBinding(endpointCtx?.request ?? undefined)
            // Better Auth's OTP record stores `hashedCode:attemptCount` as value; its trusted
            // identity is the challenge identifier, resolved by our endpoint from the signed
            // two-factor cookie. All other records in this family store the user ID directly.
            const isOtpCode = identifier.startsWith('2fa-otp-')
            if (
              !binding ||
              'denied' in binding ||
              (!isOtpCode && String(data.value ?? '') !== binding.userId)
            ) {
              return false as const
            }
            // A sign-in that presented a trusted-device record re-issues it; keep the original opt-in deadline.
            const priorExpiry = identifier.startsWith('trust-device-')
              ? getTrustDeviceExpiry(endpointCtx?.request ?? undefined)
              : undefined
            const expiresAt =
              priorExpiry && data.expiresAt instanceof Date && priorExpiry < data.expiresAt
                ? priorExpiry
                : data.expiresAt
            return { data: { ...data, expiresAt, pasSessionGeneration: binding.generation } }
          }
          // `verification.storeIdentifier` uses plain overrides for `2fa-*` / `trust-device-*`
          // (see compose-auth-options). Invite flows set InternalOperation.
          if (
            op?.kind === 'INVITATION_ACCEPT_PROVISION' ||
            op?.kind === 'INVITATION_ISSUE' ||
            op?.kind === 'INVITATION_RESEND' ||
            op?.kind === 'BOOTSTRAP'
          ) {
            return { data }
          }
          if (
            op?.kind === 'GENERIC_RESET' ||
            op?.kind === 'SET_PASSWORD_EMAIL' ||
            // Pre-hash identifiers: the hook sees the plain identifier before Better Auth hashes it.
            identifier.startsWith('reset-password:') ||
            identifier.startsWith('set-password:')
          ) {
            // BA may create reset before our ALS wraps — allow reset-password prefix only
            // when no invite-bound invitationId is being set by stranger
            if (data.invitationId != null && !op) return false as const
            return { data }
          }
          if (isBetterAuthManagedVerification(data)) return { data }
          return false as const
        },
      },
      update: {
        before: async () => false as const,
      },
      delete: {
        before: async () => {
          const op = getInternalOperation()
          if (
            op?.kind === 'INVITATION_ACCEPT_PROVISION' ||
            op?.kind === 'INVITATION_RESEND' ||
            op?.kind === 'GENERIC_RESET' ||
            op?.kind === 'SET_PASSWORD_EMAIL' ||
            op?.kind === 'RECONCILE_REPAIR'
          ) {
            return
          }
          // BA consumeVerificationValue deletes — allow when no conflicting op
          return
        },
      },
    },
  }
}
