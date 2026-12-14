import type { Block, CollectionConfig, GlobalConfig } from 'payload'
import { isAuthStoreCollection } from '../better-auth/persistence/payload/auth-store-collections'
import { applyRbacFieldAccess } from '../modules/rbac/access/apply-field-access'
import { wrapGlobalAccess, wrapModelAccess } from '../modules/rbac/access/can'
import { mergeOwnedCollectionEditViews } from '../payload/collections/owned-collection-edit-views'

/** Owned package collections (roles, invitations) — versions off + model access. */
export function applyOwnedPackageCollections(
  collections: CollectionConfig[],
  packageOwned: Set<string>,
  usersSlug: string
): CollectionConfig[] {
  return collections.map((col) => {
    if (!packageOwned.has(col.slug) || col.slug === usersSlug) return col

    const next = { ...col, versions: false as const }

    if (col.slug === 'roles' || col.slug === 'invitations') {
      next.admin = mergeOwnedCollectionEditViews({
        ...(next.admin ?? {}),
        group: 'Access',
        ...(col.slug === 'invitations' ? { hidden: false } : {}),
      })
    }

    next.access = {
      ...next.access,
      create: wrapModelAccess({
        collection: col.slug,
        op: 'create',
        packageOwned: true,
        usersSlug,
        hostAccess: next.access?.create,
      }),
      read: wrapModelAccess({
        collection: col.slug,
        op: 'read',
        packageOwned: true,
        usersSlug,
        hostAccess: next.access?.read,
      }),
      update: wrapModelAccess({
        collection: col.slug,
        op: 'update',
        packageOwned: true,
        usersSlug,
        hostAccess: next.access?.update,
      }),
      delete: wrapModelAccess({
        collection: col.slug,
        op: 'delete',
        packageOwned: true,
        usersSlug,
        hostAccess: next.access?.delete,
      }),
    }

    next.fields =
      applyRbacFieldAccess({
        fields: next.fields,
        kind: 'collections',
        slug: col.slug,
        usersSlug,
        packageOwned: true,
      }) ??
      next.fields ??
      []

    return next
  })
}

/** Payload `versions.drafts` is enabled for this collection or global. */
const hasDrafts = (config: { versions?: unknown }): boolean =>
  Boolean((config.versions as { drafts?: unknown } | undefined)?.drafts)

/** Host CMS collections — RBAC ∩ host access. */
export function applyHostCollectionsAccess(
  collections: CollectionConfig[],
  packageOwned: Set<string>,
  usersSlug = 'users',
  blocks?: ReadonlyMap<string, Block>
): CollectionConfig[] {
  return collections.map((col) => {
    // Auth Store collections are closed by their own config; RBAC and host access never apply.
    if (packageOwned.has(col.slug) || isAuthStoreCollection(col)) return col

    const host = col.access
    return {
      ...col,
      access: {
        ...host,
        create: wrapModelAccess({
          collection: col.slug,
          op: 'create',
          packageOwned: false,
          usersSlug,
          hostAccess: host?.create,
          drafts: hasDrafts(col),
        }),
        read: wrapModelAccess({
          collection: col.slug,
          op: 'read',
          packageOwned: false,
          usersSlug,
          hostAccess: host?.read,
        }),
        update: wrapModelAccess({
          collection: col.slug,
          op: 'update',
          packageOwned: false,
          usersSlug,
          hostAccess: host?.update,
          drafts: hasDrafts(col),
        }),
        delete: wrapModelAccess({
          collection: col.slug,
          op: 'delete',
          packageOwned: false,
          usersSlug,
          hostAccess: host?.delete,
        }),
        unlock: wrapModelAccess({
          collection: col.slug,
          op: 'unlock',
          packageOwned: false,
          usersSlug,
          hostAccess: host?.unlock,
        }),
        readVersions: wrapModelAccess({
          collection: col.slug,
          op: 'readVersions',
          packageOwned: false,
          usersSlug,
          hostAccess: host?.readVersions,
        }),
      },
      fields:
        applyRbacFieldAccess({
          fields: col.fields,
          blocks,
          kind: 'collections',
          slug: col.slug,
          usersSlug,
          packageOwned: false,
        }) ??
        col.fields ??
        [],
    }
  })
}

export function applyGlobalsAccess(
  globals: GlobalConfig[],
  usersSlug = 'users',
  blocks?: ReadonlyMap<string, Block>
): GlobalConfig[] {
  return globals.map((g) => {
    const host = g.access
    return {
      ...g,
      fields:
        applyRbacFieldAccess({
          fields: g.fields,
          blocks,
          kind: 'globals',
          slug: g.slug,
          usersSlug,
          packageOwned: false,
        }) ??
        g.fields ??
        [],
      access: {
        ...host,
        read: wrapGlobalAccess({
          global: g.slug,
          op: 'read',
          usersSlug,
          hostAccess: host?.read,
        }),
        update: wrapGlobalAccess({
          global: g.slug,
          op: 'update',
          usersSlug,
          hostAccess: host?.update,
          drafts: hasDrafts(g),
        }),
        readVersions: wrapGlobalAccess({
          global: g.slug,
          op: 'readVersions',
          usersSlug,
          hostAccess: host?.readVersions,
        }),
      },
    }
  })
}
