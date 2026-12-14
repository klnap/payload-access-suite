import type { CollectionAfterLogoutHook, CollectionConfig, Payload } from 'payload'
import { APIError } from 'payload'
import type { BetterAuthInstance } from '../../../../better-auth/auth-users'
import { deleteUserAuthData } from '../../../../better-auth/persistence/payload/delete-user-auth-data'
import { getInternalOperation } from '../../../../payload/context/operation-als'
import { invalidateRoleAuthorization } from '../../../rbac/index'
import {
  type AfterChangeHook,
  type AfterMeHook,
  type BeforeDeleteHook,
  type MeHook,
  toHookList,
} from './helpers'
import { guardUserLifecycle } from './lifecycle-guard'

function mergeMeRolesFromStrategy(
  responseUser: Record<string, unknown> | null | undefined,
  reqUser: unknown
): Record<string, unknown> | undefined {
  if (!reqUser || typeof reqUser !== 'object') return responseUser ?? undefined
  const strategy = reqUser as Record<string, unknown>
  const strategyRoles = strategy.roles
  if (!Array.isArray(strategyRoles) || strategyRoles.length === 0) {
    return responseUser ?? undefined
  }
  const base = responseUser ?? {
    id: strategy.id,
    email: strategy.email,
    collection: strategy.collection,
  }
  // Field RBAC can strip identity from the DB-shaped `/me` doc when the user
  // lacks `users.read` — restore from the authenticated strategy user.
  return {
    ...base,
    roles: strategyRoles,
    ...(base.email == null && strategy.email != null ? { email: strategy.email } : undefined),
    ...(base.firstName == null && strategy.firstName != null
      ? { firstName: strategy.firstName }
      : undefined),
    ...(base.lastName == null && strategy.lastName != null
      ? { lastName: strategy.lastName }
      : undefined),
    ...(base.isActive == null && strategy.isActive != null
      ? { isActive: strategy.isActive }
      : undefined),
  }
}

export function meHooks(prev: MeHook | MeHook[] | undefined): MeHook[] {
  return [
    ...toHookList(prev),
    async ({ user, args }: { user: unknown; args: { req: { user?: unknown } } }) => {
      const merged = mergeMeRolesFromStrategy(
        user as Record<string, unknown> | null | undefined,
        args.req.user
      )
      if (!merged) return
      return { user: merged }
    },
  ] as NonNullable<NonNullable<CollectionConfig['hooks']>['me']>
}

export function afterMeHooks(prev: AfterMeHook | AfterMeHook[] | undefined): AfterMeHook[] {
  return [
    ...toHookList(prev),
    async (hookArgs) => {
      const { req, response } = hookArgs as {
        req: { user?: unknown }
        response: { user?: unknown } | null
      }
      if (!response?.user) return response
      const merged = mergeMeRolesFromStrategy(response.user as Record<string, unknown>, req.user)
      if (!merged) return response
      return { ...response, user: merged }
    },
  ]
}

export function afterChangeHooks(
  prev: AfterChangeHook | AfterChangeHook[] | undefined,
  revokeAllSessions?: (payload: import('payload').Payload, userId: string) => Promise<void>
): AfterChangeHook[] {
  return [
    ...toHookList(prev),
    async ({ doc, previousDoc, req, operation }) => {
      invalidateRoleAuthorization(req)
      if (operation !== 'update' || doc?.id == null) return
      const wasActive =
        previousDoc && typeof previousDoc === 'object'
          ? (previousDoc as { isActive?: boolean }).isActive !== false
          : true
      const nowActive = (doc as { isActive?: boolean }).isActive !== false
      if (!wasActive || nowActive) return
      if (!revokeAllSessions)
        throw new Error('payload-access-suite: session revocation integration is unavailable')
      await revokeAllSessions(req.payload, String(doc.id))
    },
  ]
}

export function beforeDeleteHooks(
  prev: BeforeDeleteHook | BeforeDeleteHook[] | undefined,
  usersSlug: string,
  supersedeInvitations?: (payload: import('payload').Payload, userId: string) => Promise<void>
): BeforeDeleteHook[] {
  return [
    ...toHookList(prev),
    async ({ id, req }) => {
      invalidateRoleAuthorization(req)
      const op = getInternalOperation()
      await guardUserLifecycle(req, usersSlug, id, null)
      if (op?.kind === 'USER_DELETE') return
      const doc = (await req.payload.findByID({
        collection: usersSlug,
        id: String(id),
        depth: 1,
        overrideAccess: true,
      })) as { roles?: unknown; email?: string; provisioningStatus?: string } | null
      // Lifecycle owned by deleteSharedUser (USER_DELETE above); a stock delete here would race it.
      if (doc?.provisioningStatus === 'provisioning' || doc?.provisioningStatus === 'deleting') {
        throw new APIError('Cannot delete while user is provisioning or deleting', 409)
      }
      // Pending invites must not survive the delete: invite-accept would recreate the account.
      if (!supersedeInvitations)
        throw new Error('payload-access-suite: invitation lifecycle integration is unavailable')
      await supersedeInvitations(req.payload, String(id))
      // Sessions, credentials and two-factor secrets must not outlive the user.
      await deleteUserAuthData(req.payload, String(id), req)
    },
  ]
}

/**
 * Payload's native `POST /logout` stays mounted. With local auth disabled it only clears Payload's own cookie, so the
 * Better Auth session the request carries would stay valid after a reported logout. End that session as well.
 */
export function afterLogoutHooks(
  existing: CollectionAfterLogoutHook[] | undefined,
  getAuth: (payload: Payload) => BetterAuthInstance,
  revokeAllSessions: ((payload: Payload, userId: string) => Promise<void>) | undefined
): CollectionAfterLogoutHook[] {
  const endSession: CollectionAfterLogoutHook = async ({ req }) => {
    // Payload's `allSessions=true` means "sign out everywhere"; the hook is not told, so read the same flag.
    if (
      req.searchParams?.get('allSessions') === 'true' &&
      req.user?.id != null &&
      revokeAllSessions
    ) {
      await revokeAllSessions(req.payload, String(req.user.id))
      return
    }
    await getAuth(req.payload).api.signOut({ headers: req.headers })
  }
  return [...(existing ?? []), endSession]
}
