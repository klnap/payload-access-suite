import { describe, expect, test } from 'bun:test'
import type { FieldOp } from '../../../core/permissions/shape'
import {
  buildPermissionCatalog,
  type PermissionResource,
} from '../../../core/rbac/permission-catalog'
import { definePermissionModel, normalizeRbacRegisterItem } from '../../../core/rbac/register-model'
import { effectiveIsSuperAdmin, effectivePermissions, type PermissionPrincipal } from './can'
import { createPermissionEvaluator } from './permission-requirements'

/**
 * Reference semantics: the evaluation functions as they were before `can()` replaced them, copied unchanged.
 * `can()` must give the same answer for every requirement the catalog accepts. The deliberate differences
 * (unknown or malformed requirements fail closed, even for the SuperAdmin; operations a resource does not
 * define are refused) are asserted separately in permission-requirements.test.ts.
 */
type User = PermissionPrincipal | null | undefined

function referenceCollection(user: User, collection: string, op: string): boolean {
  if (!user || user.isActive === false) return false
  if (user.provisioningStatus && user.provisioningStatus !== 'none') return false
  if (effectiveIsSuperAdmin(user)) return true
  const perms = effectivePermissions(user)
  if (!perms) return false
  if (op === 'readVersions') return perms.collections?.[collection]?.read === true
  if (op === 'unlock') return perms.collections?.[collection]?.update === true
  return (perms.collections?.[collection] as Record<string, unknown> | undefined)?.[op] === true
}

function referenceGlobal(user: User, slug: string, op: string): boolean {
  if (!user || user.isActive === false) return false
  if (user.provisioningStatus && user.provisioningStatus !== 'none') return false
  if (effectiveIsSuperAdmin(user)) return true
  const perms = effectivePermissions(user)
  if (!perms) return false
  if (op === 'readVersions') return perms.globals?.[slug]?.read === true
  return (perms.globals?.[slug] as Record<string, unknown> | undefined)?.[op] === true
}

function referenceModel(user: User, id: string, op: string): boolean {
  if (!user || user.isActive === false) return false
  if (user.provisioningStatus && user.provisioningStatus !== 'none') return false
  if (effectiveIsSuperAdmin(user)) return true
  const perms = effectivePermissions(user)
  if (!perms) return false
  const row = perms.register?.[id] as Record<string, boolean | undefined> | undefined
  return row?.[op] === true
}

function referenceModelField(user: User, id: string, path: string, op: FieldOp): boolean {
  if (!user || user.isActive === false) return false
  if (user.provisioningStatus && user.provisioningStatus !== 'none') return false
  if (effectiveIsSuperAdmin(user)) return true
  const perms = effectivePermissions(user)
  if (!perms) return false
  const row = perms.register?.[id]
  if (row?.[op] !== true) return false
  return row.fields?.[path]?.[op] === true
}

function referenceNativeField(
  user: User,
  kind: 'collections' | 'globals',
  slug: string,
  fieldPath: string,
  op: FieldOp
): boolean {
  if (!user || user.isActive === false) return false
  if (user.provisioningStatus && user.provisioningStatus !== 'none') return false
  if (effectiveIsSuperAdmin(user)) return true
  const entityOk =
    kind === 'collections'
      ? referenceCollection(user, slug, op)
      : op === 'create'
        ? referenceGlobal(user, slug, 'update')
        : referenceGlobal(user, slug, op === 'read' ? 'read' : 'update')
  if (!entityOk) return false
  const perms = effectivePermissions(user)
  if (!perms) return false
  const row = kind === 'collections' ? perms.collections?.[slug] : perms.globals?.[slug]
  const segments = fieldPath.split('.')
  for (let i = 1; i < segments.length; i++) {
    if (row?.fields?.[segments.slice(0, i).join('.')]?.[op] === false) return false
  }
  const fieldRow = row?.fields?.[fieldPath]
  if (!fieldRow || fieldRow[op] === undefined) return entityOk
  return fieldRow[op] === true
}

const catalog = buildPermissionCatalog({
  collections: [
    {
      slug: 'articles',
      versions: { drafts: true },
      fields: [
        { type: 'text', name: 'title' },
        { type: 'text', name: 'frozen', admin: { readOnly: true } },
        {
          type: 'group',
          name: 'seo',
          fields: [
            { type: 'text', name: 'title' },
            { type: 'text', name: 'description' },
          ],
        },
        { type: 'array', name: 'tags', fields: [{ type: 'text', name: 'label' }] },
      ],
    },
    { slug: 'pages', fields: [{ type: 'text', name: 'title' }] },
    { slug: 'accounts', auth: true, fields: [{ type: 'text', name: 'email' }] },
  ],
  globals: [
    {
      slug: 'settings',
      versions: { drafts: true },
      fields: [
        { type: 'text', name: 'siteName' },
        { type: 'group', name: 'seo', fields: [{ type: 'text', name: 'title' }] },
        { type: 'array', name: 'links', fields: [{ type: 'text', name: 'url' }] },
      ],
    },
  ],
  models: [
    normalizeRbacRegisterItem(
      definePermissionModel({
        id: 'reports',
        label: 'Reports',
        ops: ['read', 'update', 'manage'],
        fields: [
          { path: 'summary', label: 'Summary' },
          { path: 'notes', label: 'Notes', ops: ['read'] },
        ],
      })
    ),
  ],
})
const can = createPermissionEvaluator(catalog)

const role = (permissions: unknown, extra: Record<string, unknown> = {}) => ({
  id: 'r',
  name: 'Role',
  permissions,
  ...extra,
})
const human = (roles: unknown, extra: Record<string, unknown> = {}) =>
  ({ type: 'human', isActive: true, authChannel: 'ba-admin-session', roles, ...extra }) as User

const allOn = (ops: string[]) => Object.fromEntries(ops.map((op) => [op, true]))
const variants: Record<string, unknown> = {
  empty: {},
  fullEntities: {
    collections: {
      articles: allOn(['create', 'read', 'update', 'delete', 'publish']),
      pages: allOn(['create', 'read', 'update', 'delete']),
      accounts: allOn(['create', 'read', 'update', 'delete']),
    },
    globals: { settings: allOn(['read', 'update', 'publish']) },
    register: { reports: allOn(['read', 'update', 'manage']) },
  },
  readOnly: {
    collections: { articles: { read: true }, pages: { read: true }, accounts: { read: true } },
    globals: { settings: { read: true } },
    register: { reports: { read: true } },
  },
  explicitFalse: { collections: { articles: { read: false, update: false } } },
  fieldDenial: {
    collections: {
      articles: {
        read: true,
        update: true,
        create: true,
        fields: { title: { update: false }, seo: { update: false, read: false } },
      },
    },
    globals: { settings: { read: true, update: true, fields: { seo: { update: false } } } },
  },
  fieldGrants: {
    collections: { articles: { read: true, fields: { title: { update: true, read: true } } } },
    globals: { settings: { update: true, fields: { siteName: { update: true } } } },
    register: {
      reports: {
        read: true,
        update: true,
        fields: { summary: { read: true, update: true }, notes: { read: true } },
      },
    },
  },
  modelOnly: { register: { reports: { manage: true, fields: { summary: { read: true } } } } },
  malformed: {
    collections: { articles: { read: 'yes', update: 1, fields: { title: { update: 'true' } } } },
    globals: { settings: 'read' },
    register: { reports: { read: null } },
  },
}

const principals: [string, User][] = [
  ['null', null],
  ['undefined', undefined],
  ['super-admin', human([{ id: 'o', name: 'Super Admin', pasSystemRole: 'super-admin' }])],
  [
    'deactivated superAdmin',
    human([{ name: 'Super Admin', pasSystemRole: 'super-admin' }], { isActive: false }),
  ],
  ['unprovisioned', human([role(variants.fullEntities)], { provisioningStatus: 'provisioning' })],
  ['unpopulated roles', human(['role-id'])],
  ['no roles', human(null)],
  [
    'api token',
    {
      collection: 'api-tokens',
      accessSuiteApiTokenPrincipal: true,
      isActive: true,
      permissions: variants.readOnly,
    } as unknown as User,
  ],
  [
    'rejected api token',
    {
      collection: 'api-tokens',
      accessSuiteApiTokenPrincipal: true,
      isActive: true,
      accessSuiteApiTokenRejected: true,
      permissions: variants.fullEntities,
    } as unknown as User,
  ],
  ...Object.entries(variants).map(([name, permissions]): [string, User] => [
    `role ${name}`,
    human([role(permissions)]),
  ]),
  ...Object.entries(variants).flatMap(([a, pa]) =>
    Object.entries(variants)
      .filter(([b]) => a < b)
      .map(([b, pb]): [string, User] => [`roles ${a}+${b}`, human([role(pa), role(pb)])])
  ),
]

function entityOps(resource: PermissionResource): string[] {
  return [...resource.ops, ...resource.derivedOps.keys()]
}

describe('differential: can() equals the pre-change evaluators for every valid requirement', () => {
  const resources = [...catalog.values()]

  test('the matrix is substantial', () => {
    expect(principals.length).toBeGreaterThan(40)
    expect(resources.length).toBe(5)
  })

  for (const [name, user] of principals) {
    test(`entity operations for ${name}`, () => {
      for (const resource of resources) {
        for (const op of entityOps(resource)) {
          const expected =
            resource.kind === 'collection'
              ? referenceCollection(user, resource.id, op)
              : resource.kind === 'global'
                ? referenceGlobal(user, resource.id, op)
                : referenceModel(user, resource.id, op)
          expect(can(user, { [resource.id]: { [op]: true } }), `${resource.id}.${op}`).toBe(
            expected
          )
        }
      }
    })

    test(`field operations for ${name}`, () => {
      for (const resource of resources) {
        for (const [path, ops] of resource.fields) {
          for (const op of ops) {
            if (
              resource.kind !== 'model' &&
              !resource.ops.has(resource.kind === 'global' && op === 'create' ? 'update' : op)
            )
              continue
            if (resource.kind === 'model' && !resource.ops.has(op)) continue
            const expected =
              resource.kind === 'model'
                ? referenceModelField(user, resource.id, path, op)
                : referenceNativeField(
                    user,
                    resource.kind === 'collection' ? 'collections' : 'globals',
                    resource.id,
                    path,
                    op
                  )
            expect(
              can(user, { [resource.id]: { [op]: [path] } }),
              `${resource.id}.${op}[${path}]`
            ).toBe(expected)
          }
        }
      }
    })
  }

  test('a conjunction equals the conjunction of its parts', () => {
    for (const [, user] of principals) {
      const parts = [
        can(user, { articles: { read: true } }),
        can(user, { settings: { read: true } }),
        can(user, { reports: { manage: true } }),
        can(user, { articles: { update: ['title', 'seo.title'] } }),
      ]
      const together = can(user, {
        articles: { read: true, update: ['title', 'seo.title'] },
        settings: { read: true },
        reports: { manage: true },
      })
      expect(together).toBe(parts.every(Boolean))
    }
  })
})
