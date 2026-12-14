import type { Block, Field, FieldAccess } from 'payload'
import { hasBaAdminSession } from '../../../better-auth/security/admin-session'
import { nativeFieldGrant } from '../../../core/permissions/grants'
import { blockPath, fieldPath } from '../../../core/permissions/shape'
import {
  effectiveIsSuperAdmin,
  effectivePermissions,
  principalEligible,
  type RolePermissions,
} from './can'
import { ensureRoleDocs, requestPermissions } from './ensure-role-docs'

type UserLike = {
  id?: string | number
  type?: string
  roles?: Array<{ name?: string; permissions?: RolePermissions } | string>
  isActive?: boolean
  provisioningStatus?: string
}

type FieldOp = 'create' | 'read' | 'update'

/**
 * Fields a user may read on their own `users` doc without `users.read`.
 * Needed for `/me` + account UI; everything else falls through to matrix RBAC
 * (avoids leaking provisioning hashes, internal ids, etc. via blanket self-read).
 */
const USERS_SELF_READ_FIELDS = new Set([
  'email',
  'firstName',
  'lastName',
  'roles',
  'roleLabels',
  'isActive',
  'provisioningStatus',
  'avatar',
  'identity',
  'authAccountInsights',
  'adminUserSessions',
  'createdAt',
  'updatedAt',
  'collection',
])

function isUsersSelfReadField(fieldPath: string): boolean {
  // Whole paths only: a host field that happens to end in an allowed name is not self-readable.
  return USERS_SELF_READ_FIELDS.has(fieldPath) || fieldPath.startsWith('identity.')
}

function fieldFlagAllowed(
  user: UserLike | null | undefined,
  kind: 'collections' | 'globals',
  slug: string,
  fieldPath: string,
  op: FieldOp,
  req: { transactionID?: unknown }
): boolean {
  if (!principalEligible(user)) return false
  if (effectiveIsSuperAdmin(user)) return true
  const perms = requestPermissions(req, user, () => effectivePermissions(user))
  return perms !== null && nativeFieldGrant(perms, kind, slug, fieldPath, op)
}

function wrapRbacFieldAccess(args: {
  kind: 'collections' | 'globals'
  slug: string
  usersSlug?: string
  fieldPath: string
  op: FieldOp
  packageOwned: boolean
  hostAccess?: FieldAccess
}): FieldAccess {
  return async (ctx) => {
    await ensureRoleDocs(ctx.req as never, args.usersSlug)
    const user = ctx.req.user as UserLike | undefined
    if (args.packageOwned) {
      if (!user) return false
      if (!hasBaAdminSession(user)) return false
    } else if (!user) {
      // Collection/global access controls public access; an omitted field callback keeps Payload's default.
      if (!args.hostAccess) return true
      return Boolean(await args.hostAccess(ctx))
    }

    // Self-read allowlist on the auth users collection — identity for `/me` / account without `users.read`.
    // Do not blanket-allow every field (provisioning hashes, internal ops, …).
    const docId = ctx.id ?? (ctx.doc as { id?: unknown } | undefined)?.id
    if (
      args.op === 'read' &&
      args.packageOwned &&
      args.slug === args.usersSlug &&
      user?.id != null &&
      docId != null &&
      String(user.id) === String(docId) &&
      isUsersSelfReadField(args.fieldPath)
    ) {
      if (!args.hostAccess) return true
      return Boolean(await args.hostAccess(ctx))
    }

    if (!fieldFlagAllowed(user, args.kind, args.slug, args.fieldPath, args.op, ctx.req)) {
      return false
    }
    if (!args.hostAccess) return true
    return Boolean(await args.hostAccess(ctx))
  }
}

function mergeFieldAccess(
  field: Field,
  args: {
    kind: 'collections' | 'globals'
    slug: string
    usersSlug?: string
    fieldPath: string
    packageOwned: boolean
  }
): Field {
  const host = 'access' in field ? field.access : undefined
  const wrap = (op: FieldOp) =>
    wrapRbacFieldAccess({
      ...args,
      op,
      hostAccess: host?.[op] as FieldAccess | undefined,
    })

  return {
    ...field,
    access: {
      ...host,
      create: wrap('create'),
      read: wrap('read'),
      update: wrap('update'),
    },
  } as Field
}

type FieldLike = Field & {
  fields?: FieldLike[]
  tabs?: Array<{ name?: string; fields?: FieldLike[] }>
  blocks?: Array<{ fields?: FieldLike[] }>
}

function applyToFields(
  fields: Field[] | undefined,
  ctx: {
    kind: 'collections' | 'globals'
    slug: string
    usersSlug?: string
    packageOwned: boolean
    blocks?: ReadonlyMap<string, Block>
    pathPrefix: string
  }
): Field[] | undefined {
  if (!fields?.length) return fields
  return fields.map((raw) => {
    const f = raw as FieldLike
    if (f.type === 'ui') return f
    if ('tabs' in f && Array.isArray(f.tabs)) {
      return {
        ...f,
        tabs: f.tabs.map((tab) => {
          const tabPath = tab.name ? fieldPath(ctx.pathPrefix, tab.name) : ctx.pathPrefix
          return {
            ...tab,
            fields: applyToFields(tab.fields as Field[], {
              ...ctx,
              pathPrefix: tabPath,
            }),
          }
        }),
      } as Field
    }
    if (
      (f.type === 'row' || f.type === 'collapsible' || f.type === 'group') &&
      Array.isArray(f.fields)
    ) {
      const named = 'name' in f && typeof f.name === 'string' ? f.name : undefined
      const nextPath = named ? fieldPath(ctx.pathPrefix, named) : ctx.pathPrefix
      let next = {
        ...f,
        fields: applyToFields(f.fields, { ...ctx, pathPrefix: nextPath }),
      } as FieldLike
      if (named && f.type === 'group') {
        next = mergeFieldAccess(next as Field, {
          ...ctx,
          fieldPath: nextPath,
        }) as FieldLike
      }
      return next as Field
    }
    if (f.type === 'array' && f.name && Array.isArray(f.fields)) {
      const path = fieldPath(ctx.pathPrefix, f.name)
      const withChildren = {
        ...mergeFieldAccess(f as Field, { ...ctx, fieldPath: path }),
        fields: applyToFields(f.fields, { ...ctx, pathPrefix: path }),
      }
      return withChildren as Field
    }
    if (f.type === 'blocks' && f.name) {
      const path = fieldPath(ctx.pathPrefix, f.name)
      // Payload passes no schema path to FieldAccess. Bind a separate copy at each use,
      // including slug references; never install a location-specific callback on config.blocks.
      const wrap = (block: Block): Block => ({
        ...block,
        fields:
          applyToFields(block.fields, { ...ctx, pathPrefix: blockPath(path, block.slug) }) ?? [],
      })
      const wrapped = mergeFieldAccess(f, { ...ctx, fieldPath: path })
      if (f.blockReferences) {
        return {
          ...wrapped,
          blockReferences: f.blockReferences.map((ref) => {
            const block = typeof ref === 'string' ? ctx.blocks?.get(ref) : ref
            return block ? wrap(block) : ref
          }),
        } as Field
      }
      return { ...wrapped, blocks: f.blocks.map(wrap) } as Field
    }
    if (!('name' in f) || typeof f.name !== 'string') return f
    const path = fieldPath(ctx.pathPrefix, f.name)
    return mergeFieldAccess(f as Field, { ...ctx, fieldPath: path })
  })
}

/** Attach RBAC field access from role permissions JSON (paths match permissions matrix). */
export function applyRbacFieldAccess(args: {
  fields: Field[] | undefined
  blocks?: ReadonlyMap<string, Block>
  kind: 'collections' | 'globals'
  slug: string
  /** Auth users collection slug; required only for the users collection's self-read allowlist. */
  usersSlug?: string
  packageOwned: boolean
}): Field[] | undefined {
  return applyToFields(args.fields, {
    kind: args.kind,
    slug: args.slug,
    usersSlug: args.usersSlug,
    packageOwned: args.packageOwned,
    blocks: args.blocks,
    pathPrefix: '',
  })
}
