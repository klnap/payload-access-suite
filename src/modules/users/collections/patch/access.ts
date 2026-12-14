import type { CollectionConfig, Where } from 'payload'
import {
  canAccessAdmin,
  canCallerAccessTargetUser,
  loadUserForAccessCheck,
  resolveCallerCeiling,
  roleIdsOutsideCallerCeiling,
  wrapModelAccess,
} from '../../../rbac/index'
import { loadUserIdsHoldingRoles } from '../../services/load-user-ids-holding-roles'
import { ROLE_CEILING_MAX_PAGES, ROLE_CEILING_PAGE_SIZE } from './helpers'

export function usersAccess(
  hostAccess: CollectionConfig['access'],
  usersSlug: string
): NonNullable<CollectionConfig['access']> {
  const wrappedDelete = wrapModelAccess({
    collection: usersSlug,
    op: 'delete',
    packageOwned: true,
    usersSlug,
    hostAccess: hostAccess?.delete,
  })
  const wrappedUsersRead = wrapModelAccess({
    collection: usersSlug,
    op: 'read',
    packageOwned: true,
    usersSlug,
    hostAccess: hostAccess?.read,
  })
  const wrappedUsersUpdate = wrapModelAccess({
    collection: usersSlug,
    op: 'update',
    packageOwned: true,
    usersSlug,
    hostAccess: hostAccess?.update,
  })
  return {
    ...hostAccess,
    admin: async (args) =>
      canAccessAdmin(args.req.user) && ((await hostAccess?.admin?.(args)) ?? true),
    // Block /create + Create New. Invite = Drawer → /api/access-suite/invitations/invite. Hook still DENY stock create.
    create: () => false,
    read: async (ctx) => {
      const caller = ctx.req.user as
        | { id?: string | number; collection?: string }
        | null
        | undefined
      if (
        ctx.id != null &&
        caller?.id != null &&
        caller.collection === usersSlug &&
        String(ctx.id) === String(caller.id)
      ) {
        const self = await loadUserForAccessCheck(ctx.req, usersSlug, String(ctx.id))
        if (!self || self.isActive === false) return false
        return true
      }
      const base = await wrappedUsersRead(ctx)
      if (base === false) return false
      if (ctx.id != null) {
        const target = await loadUserForAccessCheck(ctx.req, usersSlug, String(ctx.id))
        if (!canCallerAccessTargetUser(ctx.req.user as never, target)) return false
      }
      const clauses: Where[] = []
      // List/find without id: hide users holding any role above caller's ceiling (incl. SuperAdmin).
      // Do NOT hide `provisioning` anchors — otherwise invite conflicts with an invisible user.
      if (ctx.id == null) {
        const ceiling = resolveCallerCeiling(ctx.req.user as never)
        if (ceiling !== 'super-admin') {
          try {
            const blocked = new Set<string>()
            for (let page = 1; page <= ROLE_CEILING_MAX_PAGES; page += 1) {
              const result = await ctx.req.payload.find({
                collection: 'roles',
                limit: ROLE_CEILING_PAGE_SIZE,
                page,
                depth: 0,
                overrideAccess: true,
                req: ctx.req,
              })
              for (const id of roleIdsOutsideCallerCeiling(result.docs as never, ceiling)) {
                blocked.add(id)
              }
              if (!result.hasNextPage) break
              if (page === ROLE_CEILING_MAX_PAGES) {
                ctx.req.payload.logger.error(
                  `Role visibility exceeded ${ROLE_CEILING_MAX_PAGES * ROLE_CEILING_PAGE_SIZE} roles`
                )
                return false
              }
            }
            if (blocked.size > 0) {
              // Exclude whole users: a `roles` clause would only drop the blocked join rows.
              const hidden = await loadUserIdsHoldingRoles(ctx.req, usersSlug, [...blocked])
              if (hidden.length > 0) clauses.push({ id: { not_in: hidden } })
            }
          } catch (error) {
            ctx.req.payload.logger.error(
              { err: error },
              'Failed to resolve role visibility for the users list'
            )
            return false
          }
        }
      }
      if (clauses.length === 0) {
        if (base === true) return true
        if (typeof base === 'object' && base !== null) return base
        return true
      }
      const hide = clauses.length === 1 ? (clauses[0] ?? { and: clauses }) : { and: clauses }
      if (base === true) return hide
      if (typeof base === 'object' && base !== null) {
        return { and: [base, hide] }
      }
      return hide
    },
    update: async (ctx) => {
      // Bulk PATCH /api/users (no id) would skip per-doc ceiling / SuperAdmin gates.
      if (ctx.id == null) return false
      const base = await wrappedUsersUpdate(ctx)
      if (base === false) return false
      const target = await loadUserForAccessCheck(ctx.req, usersSlug, String(ctx.id))
      if (!canCallerAccessTargetUser(ctx.req.user as never, target)) return false
      return base
    },
    delete: async (ctx) => {
      // No id: schema/UI permission probe — allow when role has users.delete.
      // Actual bulk delete is blocked by `disableBulkDelete`.
      if (ctx.id == null) {
        return wrappedDelete(ctx)
      }
      const caller = ctx.req.user as { id?: string | number } | null | undefined
      if (caller?.id != null && String(ctx.id) === String(caller.id)) {
        return false
      }
      const target = await loadUserForAccessCheck(ctx.req, usersSlug, String(ctx.id))
      if (!canCallerAccessTargetUser(ctx.req.user as never, target)) return false
      return wrappedDelete(ctx)
    },
    // Auth lock/unlock is Better Auth — deny Payload unlock surface.
    unlock: () => false,
  }
}
