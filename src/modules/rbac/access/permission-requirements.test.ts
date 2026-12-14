import { describe, expect, test } from 'bun:test'
import {
  buildPermissionCatalog,
  type PermissionCatalog,
} from '../../../core/rbac/permission-catalog'
import { definePermissionModel, normalizeRbacRegisterItem } from '../../../core/rbac/register-model'
import type { PermissionPrincipal } from './can'
import { createPermissionEvaluator, type PermissionRequirements } from './permission-requirements'

const reports = normalizeRbacRegisterItem(
  definePermissionModel({
    id: 'reports',
    label: 'Reports',
    ops: ['read', 'update', 'manage'],
    fields: [
      { path: 'summary', label: 'Summary' },
      { path: 'notes', label: 'Notes', ops: ['read', 'update'] },
      { path: 'locked', label: 'Locked', allowUpdate: false },
    ],
  })
)

const catalog: PermissionCatalog = buildPermissionCatalog({
  blocks: [{ slug: 'hero', fields: [{ type: 'text', name: 'headline' }] }],
  collections: [
    {
      slug: 'articles',
      versions: { drafts: true },
      fields: [
        { type: 'text', name: 'title' },
        { type: 'text', name: 'description' },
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
        { type: 'blocks', name: 'content', blocks: [], blockReferences: ['hero'] },
      ],
    },
    { slug: 'pages', fields: [{ type: 'text', name: 'title' }] },
    { slug: 'accounts', auth: true, versions: true, fields: [{ type: 'text', name: 'email' }] },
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
  models: [reports],
})
const can = createPermissionEvaluator(catalog)

const role = (
  permissions: Record<string, unknown> | undefined,
  extra: Record<string, unknown> = {}
) => ({
  id: `role-${Math.random()}`,
  name: 'Role',
  permissions,
  ...extra,
})
const human = (roles: unknown, extra: Record<string, unknown> = {}): PermissionPrincipal =>
  ({
    type: 'human',
    isActive: true,
    authChannel: 'ba-admin-session',
    roles,
    ...extra,
  }) as PermissionPrincipal
const superAdmin = human([{ id: 'o', name: 'Super Admin', pasSystemRole: 'super-admin' }])
const grants = (permissions: Record<string, unknown>) => human([role(permissions)])
const requirements = (value: unknown) => value as PermissionRequirements

describe('can(): requirements are one conjunction', () => {
  const editor = grants({
    collections: { articles: { read: true, update: true, publish: true }, pages: { read: true } },
    globals: { settings: { read: true } },
    register: { reports: { manage: true } },
  })

  test('single resource', () => {
    expect(can(editor, { settings: { read: true } })).toBe(true)
    expect(can(editor, { settings: { update: true } })).toBe(false)
  })

  test('several operations of one resource, all of them', () => {
    expect(can(editor, { articles: { read: true, update: true, publish: true } })).toBe(true)
    expect(can(editor, { articles: { read: true, delete: true } })).toBe(false)
  })

  test('several resources of any kind, all of them', () => {
    expect(
      can(editor, {
        articles: { read: true },
        settings: { read: true },
        reports: { manage: true },
        pages: { read: true },
      })
    ).toBe(true)
    expect(can(editor, { articles: { read: true }, reports: { read: true } })).toBe(false)
  })

  test('fields and entity operations together', () => {
    expect(
      can(editor, { articles: { read: true, update: ['title', 'description', 'seo.title'] } })
    ).toBe(true)
  })

  test('readonly requirements and dynamically built arrays are accepted', () => {
    const frozen = Object.freeze({
      articles: Object.freeze({ update: Object.freeze(['title']) as readonly string[] }),
    })
    expect(can(editor, frozen)).toBe(true)
    const dynamic: string[] = []
    dynamic.push('title', 'description')
    expect(can(editor, { articles: { update: dynamic } })).toBe(true)
  })

  test('requirements and principal are not mutated', () => {
    const request = { articles: { read: true as const, update: ['title'] } }
    const before = JSON.stringify([request, editor])
    can(editor, request)
    expect(JSON.stringify([request, editor])).toBe(before)
  })

  test('evaluation is synchronous and returns a boolean', () => {
    const result = can(editor, { settings: { read: true } })
    expect(typeof result).toBe('boolean')
    expect(result).not.toBeInstanceOf(Promise)
  })
})

describe('can(): native collection fields', () => {
  test('a field with no value of its own inherits the entity grant', () => {
    const user = grants({ collections: { articles: { update: true } } })
    expect(can(user, { articles: { update: ['title', 'seo.title', 'tags.label'] } })).toBe(true)
  })

  test('an explicit field denial wins over the entity grant', () => {
    const user = grants({
      collections: { articles: { update: true, fields: { title: { update: false } } } },
    })
    expect(can(user, { articles: { update: ['title'] } })).toBe(false)
    expect(can(user, { articles: { update: ['description'] } })).toBe(true)
  })

  test('an explicit denial on an ancestor restricts descendants', () => {
    const user = grants({
      collections: { articles: { update: true, fields: { seo: { update: false } } } },
    })
    expect(can(user, { articles: { update: ['seo.title'] } })).toBe(false)
    expect(can(user, { articles: { update: ['title'] } })).toBe(true)
  })

  test('a field grant needs the entity operation', () => {
    const user = grants({
      collections: { articles: { read: true, fields: { title: { update: true } } } },
    })
    expect(can(user, { articles: { update: ['title'] } })).toBe(false)
  })

  test('array rows, blocks fields and group rows are addressable; block internals require the slug and read-only update is denied', () => {
    const user = grants({ collections: { articles: { read: true, update: true, create: true } } })
    expect(can(user, { articles: { create: ['tags'], update: ['content', 'seo'] } })).toBe(true)
    expect(can(user, { articles: { update: ['content.hero.headline'] } })).toBe(true)
    expect(can(user, { articles: { update: ['content.headline'] } })).toBe(false)
    expect(can(user, { articles: { update: ['frozen'] } })).toBe(false)
    expect(can(user, { articles: { read: ['frozen'] } })).toBe(true)
  })

  test('publication and version operations keep their mappings', () => {
    // `readVersions` is answered by `read` and `unlock` by `update`.
    const withoutRead = grants({ collections: { articles: { update: true } } })
    expect(can(withoutRead, { articles: { readVersions: true } })).toBe(false)
    const withRead = grants({ collections: { articles: { read: true } } })
    expect(can(withRead, { articles: { readVersions: true } })).toBe(true)
    const reader = grants({ collections: { articles: { read: true } } })
    expect(can(reader, { accounts: { readVersions: true } })).toBe(false)
    const accountReader = grants({ collections: { accounts: { read: true, update: true } } })
    expect(can(accountReader, { accounts: { readVersions: true, unlock: true } })).toBe(true)
    // `publish` exists only where drafts are enabled.
    expect(can(superAdmin, { pages: { publish: true } })).toBe(false)
    expect(can(superAdmin, { articles: { publish: true } })).toBe(true)
    // `unlock` exists only on an auth collection, `readVersions` only with versions.
    expect(can(superAdmin, { pages: { unlock: true } })).toBe(false)
    expect(can(superAdmin, { pages: { readVersions: true } })).toBe(false)
  })
})

describe('can(): global fields', () => {
  test('creating an array row in a global needs the global update grant', () => {
    expect(
      can(grants({ globals: { settings: { update: true } } }), { settings: { create: ['links'] } })
    ).toBe(true)
    expect(
      can(grants({ globals: { settings: { read: true } } }), { settings: { create: ['links'] } })
    ).toBe(false)
  })

  test('a global has no entity-level create', () => {
    expect(can(superAdmin, { settings: { create: true } })).toBe(false)
  })

  test('read and update fields map to read and update', () => {
    const user = grants({ globals: { settings: { read: true } } })
    expect(can(user, { settings: { read: ['siteName', 'seo.title'] } })).toBe(true)
    expect(can(user, { settings: { update: ['siteName'] } })).toBe(false)
  })

  test('ancestor and explicit denials apply', () => {
    const user = grants({
      globals: { settings: { update: true, fields: { seo: { update: false } } } },
    })
    expect(can(user, { settings: { update: ['seo.title'] } })).toBe(false)
    expect(can(user, { settings: { update: ['siteName'] } })).toBe(true)
  })
})

describe('can(): custom permission models', () => {
  test('entity operations are custom and explicit', () => {
    const user = grants({ register: { reports: { read: true, manage: true } } })
    expect(can(user, { reports: { read: true, manage: true } })).toBe(true)
    expect(can(user, { reports: { update: true } })).toBe(false)
  })

  test('fields never inherit the entity grant', () => {
    const user = grants({ register: { reports: { read: true, update: true } } })
    expect(can(user, { reports: { update: ['summary'] } })).toBe(false)
    const explicit = grants({
      register: { reports: { update: true, fields: { summary: { update: true } } } },
    })
    expect(can(explicit, { reports: { update: ['summary'] } })).toBe(true)
  })

  test('a field grant needs the entity operation', () => {
    const user = grants({ register: { reports: { fields: { summary: { read: true } } } } })
    expect(can(user, { reports: { read: ['summary'] } })).toBe(false)
  })

  test('field operations follow the field definition', () => {
    const user = grants({
      register: {
        reports: {
          read: true,
          update: true,
          fields: { notes: { create: true, update: true }, locked: { update: true } },
        },
      },
    })
    expect(can(user, { reports: { update: ['notes'] } })).toBe(true)
    // `notes` has no create column, `locked` has no update column, and the model has no create entity operation.
    expect(can(user, { reports: { create: ['notes'] } })).toBe(false)
    expect(can(user, { reports: { update: ['locked'] } })).toBe(false)
  })
})

describe('can(): principals', () => {
  test('roles combine additively across requirements', () => {
    const user = human([
      role({ collections: { articles: { read: true } } }),
      role({ collections: { articles: { update: true } }, globals: { settings: { read: true } } }),
    ])
    expect(can(user, { articles: { read: true, update: true }, settings: { read: true } })).toBe(
      true
    )
    expect(can(user, { articles: { delete: true } })).toBe(false)
  })

  test('an explicit false in one role does not defeat a grant in another', () => {
    const user = human([
      role({ collections: { articles: { read: false } } }),
      role({ collections: { articles: { read: true } } }),
    ])
    expect(can(user, { articles: { read: true } })).toBe(true)
  })

  test('unpopulated, missing and malformed roles confer nothing', () => {
    for (const roles of [
      ['role-id'],
      [1, 2],
      [],
      null,
      undefined,
      [null],
      [{}],
      [role(undefined)],
    ]) {
      expect(can(human(roles), { articles: { read: true } })).toBe(false)
    }
    const malformed = grants({ collections: { articles: { read: 'yes', update: 1 } } })
    expect(can(malformed, { articles: { read: true } })).toBe(false)
    expect(can(malformed, { articles: { update: true } })).toBe(false)
  })

  test('absent, deactivated and unprovisioned principals are denied, the SuperAdmin included', () => {
    const request = { pages: { read: true as const } }
    expect(can(null, request)).toBe(false)
    expect(can(undefined, request)).toBe(false)
    expect(can({ ...superAdmin, isActive: false }, request)).toBe(false)
    expect(can({ ...superAdmin, provisioningStatus: 'provisioning' }, request)).toBe(false)
    expect(
      can({ ...grants({ collections: { pages: { read: true } } }), isActive: false }, request)
    ).toBe(false)
  })

  test('numeric and string identifiers, nullable fields and populated roles are accepted', () => {
    const user = {
      id: 7,
      isActive: null,
      provisioningStatus: null,
      roles: [{ id: 3, name: null, permissions: { collections: { pages: { read: true } } } }],
    } as unknown as PermissionPrincipal
    expect(can(user, { pages: { read: true } })).toBe(true)
  })

  test('an API Token principal holds only its own grants and is never the SuperAdmin', () => {
    const token = {
      collection: 'api-tokens',
      accessSuiteApiTokenPrincipal: true,
      isActive: true,
      permissions: { collections: { pages: { read: true } } },
    } as unknown as PermissionPrincipal
    expect(can(token, { pages: { read: true } })).toBe(true)
    expect(can(token, { articles: { read: true } })).toBe(false)
    const claimsSuperAdmin = { ...token, roles: [superAdmin.roles?.[0]] } as never
    expect(can(claimsSuperAdmin, { articles: { read: true } })).toBe(false)
    expect(
      can({ ...token, accessSuiteApiTokenRejected: true } as never, { pages: { read: true } })
    ).toBe(false)
  })

  test('the SuperAdmin passes every valid requirement', () => {
    const request = {
      articles: { read: true, update: ['title', 'seo.title'], publish: true },
      settings: { create: ['links'] },
      reports: { manage: true, update: ['summary'] },
    } satisfies PermissionRequirements
    expect(can(superAdmin, request)).toBe(true)
  })
})

describe('can(): fail closed on invalid requirements, for the SuperAdmin too', () => {
  const invalid: [string, unknown][] = [
    ['empty object', {}],
    ['unknown resource', { nonexistent: { read: true } }],
    ['empty operations object', { articles: {} }],
    ['unknown operation', { articles: { frobnicate: true } }],
    ['operation the resource lacks', { pages: { publish: true } }],
    ['global entity create', { settings: { create: true } }],
    ['unknown field', { articles: { update: ['nope'] } }],
    ['nested block internal', { articles: { update: ['content.headline'] } }],
    ['field operation the field lacks', { articles: { update: ['frozen'] } }],
    ['empty field array', { articles: { update: [] } }],
    ['entity operations as an array', { articles: { read: ['title'], delete: ['title'] } }],
    ['field value not a string', { articles: { update: [1] } }],
    ['empty field name', { articles: { update: [''] } }],
    ['sparse array', { articles: { update: new Array(2) } }],
    ['nested array', { articles: { update: [['title']] } }],
    ['false', { articles: { read: false } }],
    ['null', { articles: { read: null } }],
    ['undefined', { articles: { read: undefined } }],
    ['number', { articles: { read: 1 } }],
    ['string', { articles: { read: 'true' } }],
    ['object', { articles: { read: {} } }],
    ['resource not an object', { articles: true }],
    ['resource is an array', { articles: [] }],
    ['top level array', []],
    ['top level string', 'articles'],
    ['top level null', null],
    ['top level undefined', undefined],
    ['top level number', 1],
    [
      'one valid and one invalid resource',
      { articles: { read: true }, nonexistent: { read: true } },
    ],
    ['one valid and one invalid operation', { articles: { read: true, nope: true } }],
    ['field op on a model without that entity op', { reports: { create: ['summary'] } }],
    ['model op as a field array', { reports: { manage: ['summary'] } }],
  ]
  for (const [name, request] of invalid) {
    test(name, () => {
      expect(can(superAdmin, requirements(request))).toBe(false)
      expect(
        can(
          grants({ collections: { articles: { read: true, update: true } } }),
          requirements(request)
        )
      ).toBe(false)
    })
  }

  test('duplicate field names are harmless', () => {
    expect(can(superAdmin, { articles: { update: ['title', 'title'] } })).toBe(true)
  })
})

describe('can(): prototype and hostile objects', () => {
  const editor = grants({ collections: { articles: { read: true } } })

  test('inherited requirement properties are not requirements', () => {
    const inherited = Object.create({ articles: { read: true } })
    expect(can(superAdmin, requirements(inherited))).toBe(false)
    const operations = Object.create({ read: true })
    expect(can(superAdmin, requirements({ articles: operations }))).toBe(false)
  })

  test('prototype-named keys resolve to nothing', () => {
    for (const key of ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty']) {
      const parsed = JSON.parse(`{"${key}":{"read":true}}`)
      expect(can(superAdmin, requirements(parsed))).toBe(false)
      expect(can(superAdmin, requirements({ articles: { [key]: true } }))).toBe(false)
      expect(can(superAdmin, requirements({ articles: { update: [key] } }))).toBe(false)
    }
  })

  test('a polluted Object.prototype supplies no grant', () => {
    const polluted = Object.prototype as unknown as Record<string, unknown>
    polluted.read = true
    polluted.update = true
    polluted.articles = { read: true }
    try {
      const bare = grants({ collections: { articles: {} }, globals: {}, register: {} })
      expect(can(bare, { articles: { read: true } })).toBe(false)
      expect(can(bare, { articles: { update: ['title'] } })).toBe(false)
      expect(can(bare, { settings: { read: true } })).toBe(false)
      expect(can(bare, { reports: { read: true } })).toBe(false)
      expect(can(bare, { reports: { update: ['summary'] } })).toBe(false)
    } finally {
      delete polluted.read
      delete polluted.update
      delete polluted.articles
    }
  })

  test('accessor properties and throwing proxies are malformed, not errors', () => {
    const accessor = Object.defineProperty({}, 'articles', {
      enumerable: true,
      get() {
        throw new Error('getter ran')
      },
    })
    expect(can(superAdmin, requirements(accessor))).toBe(false)
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error('trap ran')
        },
      }
    )
    expect(can(superAdmin, requirements(hostile))).toBe(false)
    expect(can(editor, { articles: { read: true } })).toBe(true)
  })
})

describe('can(): grants are isolated by resource kind', () => {
  test('a grant under another kind never answers for this identifier', () => {
    expect(
      can(grants({ globals: { articles: { read: true } } }), { articles: { read: true } })
    ).toBe(false)
    expect(
      can(grants({ register: { articles: { read: true } } }), { articles: { read: true } })
    ).toBe(false)
    expect(
      can(grants({ collections: { settings: { read: true } } }), { settings: { read: true } })
    ).toBe(false)
    expect(
      can(grants({ collections: { reports: { manage: true } } }), { reports: { manage: true } })
    ).toBe(false)
  })
})

describe('catalog identity', () => {
  const input = {
    collections: [{ slug: 'shared', fields: [] }],
    globals: [{ slug: 'other', fields: [] }],
  }

  test('a collection slug and a global slug must differ', () => {
    expect(() =>
      buildPermissionCatalog({ ...input, globals: [{ slug: 'shared', fields: [] }] })
    ).toThrow(/"shared" is claimed by both a collection and a global/)
  })

  test('a model id must not reuse a collection slug or a global slug', () => {
    const model = (id: string) =>
      normalizeRbacRegisterItem(definePermissionModel({ id, label: id }))
    expect(() => buildPermissionCatalog({ ...input, models: [model('shared')] })).toThrow(
      /"shared" is claimed by both a collection and a model/
    )
    expect(() => buildPermissionCatalog({ ...input, models: [model('other')] })).toThrow(
      /"other" is claimed by both a global and a model/
    )
  })

  test('distinct identifiers are fine', () => {
    expect(buildPermissionCatalog(input).size).toBe(2)
  })
})

describe('can(): keys that hide a requirement are malformed', () => {
  const member = grants({ collections: { articles: { read: true } } })

  test('symbol and non-enumerable own keys fail closed instead of being skipped', () => {
    const symbolic = { articles: { read: true as const, [Symbol('hidden')]: true } }
    expect(can(superAdmin, requirements(symbolic))).toBe(false)
    expect(can(member, requirements(symbolic))).toBe(false)
    const hiddenResource = Object.defineProperty({ articles: { read: true } }, 'pages', {
      value: { read: true },
      enumerable: false,
    })
    expect(can(member, requirements(hiddenResource))).toBe(false)
    const hiddenOperation = Object.defineProperty({ read: true }, 'delete', {
      value: true,
      enumerable: false,
    })
    expect(can(member, requirements({ articles: hiddenOperation }))).toBe(false)
  })

  test('a field array with holes or extra own properties is malformed', () => {
    const extra = Object.assign(['title'], { sneaky: 'description' })
    expect(can(superAdmin, requirements({ articles: { update: extra } }))).toBe(false)
    const hidden = Object.defineProperty(['title'], 'hidden', { value: 1, enumerable: false })
    expect(can(superAdmin, requirements({ articles: { update: hidden } }))).toBe(false)
  })
})

describe('can(): machine principals keep their eligibility rules', () => {
  const guarded = buildPermissionCatalog({
    collections: [
      { slug: 'open', fields: [] },
      { slug: 'guarded', fields: [], access: { read: () => true } },
      { slug: 'roles', fields: [] },
    ],
    globals: [
      {
        slug: 'conditional',
        fields: [{ type: 'text', name: 'note', access: { read: () => true } }],
      },
    ],
    ownedCollections: new Set(['roles']),
  })
  const guardedCan = createPermissionEvaluator(guarded)
  const token = {
    collection: 'api-tokens',
    accessSuiteApiTokenPrincipal: true,
    isActive: true,
    permissions: {
      collections: { open: { read: true }, guarded: { read: true }, roles: { read: true } },
      globals: { conditional: { read: true } },
    },
  } as unknown as PermissionPrincipal

  test('grants on resources the token may not hold never count', () => {
    expect(guardedCan(token, { open: { read: true } })).toBe(true)
    expect(guardedCan(token, { guarded: { read: true } })).toBe(false)
    expect(guardedCan(token, { conditional: { read: true } })).toBe(false)
    expect(guardedCan(token, { roles: { read: true } })).toBe(false)
    expect(guardedCan(token, { open: { read: true }, guarded: { read: true } })).toBe(false)
  })

  test('people are not subject to the machine rule', () => {
    const person = grants({ collections: { guarded: { read: true } } })
    expect(guardedCan(person, { guarded: { read: true } })).toBe(true)
  })
})

describe("can(): Access Suite's own collections need the Access Suite admin session", () => {
  const owned = buildPermissionCatalog({
    collections: [
      { slug: 'roles', fields: [] },
      { slug: 'pages', fields: [] },
    ],
    ownedCollections: new Set(['roles']),
  })
  const ownedCan = createPermissionEvaluator(owned)
  const readsRoles = { collections: { roles: { read: true }, pages: { read: true } } }

  test('a principal without the session channel is refused for owned collections only', () => {
    const noSession = human([role(readsRoles)], { authChannel: undefined })
    expect(ownedCan(noSession, { roles: { read: true } })).toBe(false)
    expect(ownedCan(noSession, { pages: { read: true } })).toBe(true)
    expect(ownedCan(human([role(readsRoles)]), { roles: { read: true } })).toBe(true)
  })

  test('the SuperAdmin needs the session too, as in native access', () => {
    const noSession = human([{ name: 'Super Admin', pasSystemRole: 'super-admin' }], {
      authChannel: undefined,
    })
    expect(ownedCan(noSession, { roles: { read: true } })).toBe(false)
    expect(ownedCan(superAdmin, { roles: { read: true } })).toBe(true)
  })
})
