import type { Access, Where } from 'payload'
import { hasBaAdminSession } from '../../../better-auth/security/admin-session'
import { keepBooleanGrantLeaves } from '../../../core/permissions/grant-leaves'
import {
  type CollectionGrantOp,
  collectionGrant,
  type GlobalGrantOp,
  globalGrant,
  modelFieldGrant,
  modelGrant,
} from '../../../core/permissions/grants'
import type { RolePermissions } from '../../../core/permissions/role-permissions'
import { emptyPermissions } from '../../../core/permissions/shape'
import { unionRolePermissions } from '../../../core/permissions/union-role-permissions'
import { isSuperAdminRole } from '../../../core/rbac/is-super-admin-role'
import { isApiTokenPrincipal } from '../../../core/rbac/principals'
import { ensureRoleDocs, requestPermissions } from './ensure-role-docs'

export type { RolePermissions } from '../../../core/permissions/role-permissions'

/** A populated role as Payload generates it: ids may be numbers, optional fields may be `null`. */
type RoleDoc = {
  id?: string | number
  name?: string | null
  pasSystemRole?: string | null
  /** Persisted JSON; only boolean grant leaves are honoured, anything else is dropped on read. */
  permissions?: unknown
}

/** Payload `req.user` and RBAC user docs — index signature keeps assignability from generated Payload types. */
export type PermissionPrincipal = {
  type?: string
  authChannel?: string
  roles?: Array<RoleDoc | string | number> | null
  isActive?: boolean | null
  provisioningStatus?: string | null
  accessSuiteApiTokenPrincipal?: boolean
  accessSuiteApiTokenRejected?: boolean
} & Record<string, unknown>

type UserLike = PermissionPrincipal

function roleDocs(user: UserLike | null | undefined): RoleDoc[] {
  if (!user) return []
  if (!Array.isArray(user.roles) || user.roles.length === 0) return []
  return user.roles.filter((r): r is RoleDoc => typeof r === 'object' && r != null)
}

/** Active and fully provisioned: the floor every permission decision shares. */
export function principalEligible(
  user: PermissionPrincipal | null | undefined
): user is PermissionPrincipal {
  if (!user || user.isActive === false || user.deletedAt != null) return false
  if (effectiveIsSuperAdmin(user) && (user.isActive === null || user.provisioningStatus === null))
    return false
  return !user.provisioningStatus || user.provisioningStatus === 'none'
}

export function effectiveIsSuperAdmin(user: PermissionPrincipal | null | undefined): boolean {
  if (isApiTokenPrincipal(user)) return false
  return roleDocs(user).some((r) => isSuperAdminRole(r))
}

/**
 * Resolves Payload-side RBAC from `req.user` roles (not client input).
 * Trust: authenticated identity → role docs → union grants → Payload access checks.
 */
export function effectivePermissions(
  user: PermissionPrincipal | null | undefined
): RolePermissions | null {
  if (isApiTokenPrincipal(user)) {
    if (user?.isActive !== true || user.accessSuiteApiTokenRejected === true) return null
    return keepBooleanGrantLeaves(user?.permissions as RolePermissions | undefined) ?? null
  }
  const roles = roleDocs(user).filter((r) => !isSuperAdminRole(r))
  if (roles.length === 0) {
    return effectiveIsSuperAdmin(user) ? emptyPermissions() : null
  }
  let out: RolePermissions = {}
  for (const r of roles) {
    const p = r.permissions as RolePermissions | null | undefined
    if (!p) continue
    const slice: RolePermissions = {
      collections: p.collections,
      globals: p.globals,
      register: p.register,
    }
    out = unionRolePermissions(out, slice)
  }
  if (!out.collections && !out.globals && !out.register) {
    return emptyPermissions()
  }
  // Only boolean leaves are grants; malformed persisted values are dropped here.
  return keepBooleanGrantLeaves(out)
}

/** pluginBoolean ∩ hostAccess — false ∩ anything = false; true ∩ Where = Where */
export function intersectAccess(
  plugin: boolean | Where,
  host: boolean | Where | undefined
): boolean | Where {
  if (plugin === false || host === false) return false
  if (plugin === true && (host === true || host === undefined)) return true
  if (plugin === true && typeof host === 'object') return host
  if (typeof plugin === 'object' && (host === true || host === undefined)) return plugin
  if (typeof plugin === 'object' && typeof host === 'object') {
    return { and: [plugin, host] }
  }
  return false
}

export function pluginCollectionPermission(
  user: PermissionPrincipal | null | undefined,
  collection: string,
  op: CollectionGrantOp,
  req?: { transactionID?: unknown }
): boolean {
  if (!principalEligible(user)) return false
  if (effectiveIsSuperAdmin(user)) return true
  const perms = req
    ? requestPermissions(req, user, () => effectivePermissions(user))
    : effectivePermissions(user)
  return perms !== null && collectionGrant(perms, collection, op)
}

export function pluginGlobalPermission(
  user: PermissionPrincipal | null | undefined,
  globalSlug: string,
  op: GlobalGrantOp,
  req?: { transactionID?: unknown }
): boolean {
  if (!principalEligible(user)) return false
  if (effectiveIsSuperAdmin(user)) return true
  const perms = req
    ? requestPermissions(req, user, () => effectivePermissions(user))
    : effectivePermissions(user)
  return perms !== null && globalGrant(perms, globalSlug, op)
}

/** Payload publishes via update + query flags — not a separate Access key. */
function isPayloadPublishRequest(req: { query?: Record<string, unknown> | undefined }): boolean {
  const q = req.query
  if (!q || typeof q !== 'object') return false
  if (q.publishSpecificLocale != null && q.publishSpecificLocale !== '') return true
  if (q.publishAllLocales === true || q.publishAllLocales === 'true') return true
  if (q.unpublishAllLocales === true || q.unpublishAllLocales === 'true') return true
  return false
}

/**
 * Detect publish (vs draft save). Requires entity `publish` grant — `update` alone is not enough.
 * - REST: `publishSpecificLocale` / `publishAllLocales` / unpublish flags
 * - Any write that carries `data._status === 'published'`, with or without `draft`. Payload writes the
 *   live row whenever `_status` is `published` (`isSavingDraft` is false), so the `draft` query flag must
 *   not exempt it. The admin's Save Draft and autosave send `_status: 'draft'`; Publish sends `published`,
 *   and `hasPublishPermission` probes `update` with `data._status === 'published'`.
 */
export function isPayloadPublishMutation(args: {
  req: { query?: Record<string, unknown> | undefined }
  data?: { _status?: unknown } | null
}): boolean {
  if (isPayloadPublishRequest(args.req)) return true
  return statusRequestsPublish(args.data?._status)
}

/**
 * `_status` is a string on non-localized collections and a locale-keyed object on localized-status
 * collections. A publish is any value that requests `published` for any locale.
 */
function statusRequestsPublish(status: unknown): boolean {
  if (status === 'published') return true
  if (typeof status !== 'object' || status === null || Array.isArray(status)) return false
  return Object.values(status).some((value) => value === 'published')
}

export function canAccessAdmin(user: PermissionPrincipal | null | undefined): boolean {
  if (!principalEligible(user)) return false
  if (!hasBaAdminSession(user)) return false
  if (effectiveIsSuperAdmin(user)) return true
  // any assigned role ⇒ panel entry (content still gated by wrapModelAccess)
  return roleDocs(user).length > 0
}

/** Field row on a register model — parent entity op + `permissions.register[id].fields[path][op]`. */
export function canAccessPermissionModelField(
  user: PermissionPrincipal | null | undefined,
  registerId: string,
  fieldPath: string,
  op: 'create' | 'read' | 'update'
): boolean {
  if (!principalEligible(user)) return false
  if (effectiveIsSuperAdmin(user)) return true
  const perms = effectivePermissions(user)
  return perms !== null && modelFieldGrant(perms, registerId, fieldPath, op)
}

/** Custom Access Suite permission model — `permissions.register[id][op]`. */
export function canAccessPermissionModel(
  user: PermissionPrincipal | null | undefined,
  registerId: string,
  op: string = 'read'
): boolean {
  if (!principalEligible(user)) return false
  if (effectiveIsSuperAdmin(user)) return true
  const perms = effectivePermissions(user)
  return perms !== null && modelGrant(perms, registerId, op)
}

/**
 * Package Access wrapper — package-owned: anonymous DENY;
 * requires ba-admin-session for human RBAC path.
 * Host content: anonymous → hostOnly; human → plugin ∩ host.
 */
/**
 * A draft save is a request that Payload stores as a version only: `draft=true` on the query, which is
 * what Studio's Save draft and autosave send. Any other create or update of a drafts-enabled document
 * writes the live row, so it publishes content and needs the publish grant.
 */
function isDraftSaveRequest(req: { query?: Record<string, unknown> | undefined }): boolean {
  const draft = req.query?.draft
  return draft === true || draft === 'true'
}

export function wrapModelAccess(args: {
  collection: string
  op: 'create' | 'read' | 'update' | 'delete' | 'unlock' | 'readVersions'
  packageOwned?: boolean
  hostAccess?: Access
  usersSlug?: string
  /** The collection has drafts enabled (`versions.drafts`). */
  drafts?: boolean
}): Access {
  return async (ctx) => {
    await ensureRoleDocs(ctx.req as never, args.usersSlug)
    const user = ctx.req.user as UserLike | undefined
    if (args.packageOwned) {
      if (!user) return false
      if (!hasBaAdminSession(user)) return false
    } else if (!user) {
      // content anonymous = hostOnly
      if (!args.hostAccess) return false
      return args.hostAccess(ctx)
    }

    let plugin = pluginCollectionPermission(user, args.collection, args.op, ctx.req)
    if (
      plugin &&
      (args.op === 'update' || args.op === 'create') &&
      (isPayloadPublishMutation({
        req: ctx.req,
        data: (ctx as { data?: { _status?: unknown } }).data,
      }) ||
        (args.drafts === true && !isDraftSaveRequest(ctx.req)))
    ) {
      plugin = pluginCollectionPermission(user, args.collection, 'publish', ctx.req)
    }
    const hostResult = args.hostAccess ? await args.hostAccess(ctx) : true
    return intersectAccess(plugin, hostResult as boolean | Where)
  }
}

/** Globals: anonymous → hostOnly; human → plugin ∩ host. */
export function wrapGlobalAccess(args: {
  global: string
  op: 'read' | 'update' | 'readVersions'
  hostAccess?: Access
  usersSlug?: string
  /** The global has drafts enabled (`versions.drafts`). */
  drafts?: boolean
}): Access {
  return async (ctx) => {
    await ensureRoleDocs(ctx.req as never, args.usersSlug)
    const user = ctx.req.user as UserLike | undefined
    if (!user) {
      if (!args.hostAccess) return false
      return args.hostAccess(ctx)
    }

    let plugin = pluginGlobalPermission(user, args.global, args.op, ctx.req)
    if (
      plugin &&
      args.op === 'update' &&
      (isPayloadPublishMutation({
        req: ctx.req,
        data: (ctx as { data?: { _status?: unknown } }).data,
      }) ||
        (args.drafts === true && !isDraftSaveRequest(ctx.req)))
    ) {
      plugin = pluginGlobalPermission(user, args.global, 'publish', ctx.req)
    }
    const hostResult = args.hostAccess ? await args.hostAccess(ctx) : true
    return intersectAccess(plugin, hostResult as boolean | Where)
  }
}
