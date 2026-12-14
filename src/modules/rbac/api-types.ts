import type { PermissionPrincipal } from './access/can'
import type { PermissionRequirements } from './access/permission-requirements'

/**
 * Synchronous evaluation of Access Suite grants for a principal the caller already holds, usually
 * `req.user`. These functions read the supplied object only: they do not authenticate it, populate
 * roles, query the database, or apply native Payload access policies (document-level `Where`
 * restrictions and host access callbacks). Enforce a complete decision at the native access boundary:
 * the effective authority is the Access Suite grant AND the native Payload access result.
 */
export type PermissionsApi = {
  /** True for the SuperAdmin. API Token principals are never SuperAdmins. */
  isSuperAdmin: (user: PermissionPrincipal | null | undefined) => boolean
  /** Admin panel admission: an active, fully provisioned human with an Access Suite session and a role. */
  canAccessAdmin: (user: PermissionPrincipal | null | undefined) => boolean
  /**
   * True when the principal satisfies every requirement. Resources are addressed by identifier alone
   * (collection slug, global slug or permission model id). `true` requires the entity operation; a non-empty
   * field array requires that field operation on each listed field. Requirements that name nothing in the
   * catalog, are empty or are malformed return `false`, for the SuperAdmin as well.
   */
  can: (
    user: PermissionPrincipal | null | undefined,
    requirements: PermissionRequirements
  ) => boolean
}
