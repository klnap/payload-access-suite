import { describe, expect, test } from 'bun:test'
import type { Block, Field } from 'payload'
import { buildPermissionCatalog, catalogResource } from '../../../core/rbac/permission-catalog'
import {
  API_TOKEN_PERMS_BEYOND_CEILING,
  API_TOKEN_PERMS_MALFORMED,
  API_TOKEN_PERMS_UNSAFE_HOST_ACCESS,
  assertApiTokenPermissionsAssignable,
} from './api-token-rules'

const catalog = buildPermissionCatalog({
  collections: [
    { slug: 'posts', fields: [{ name: 'title', type: 'text' }] },
    { slug: 'conditional', fields: [], access: { read: () => true } },
    { slug: 'roles', fields: [] },
  ],
  globals: [{ slug: 'settings', fields: [] }],
  ownedCollections: new Set(['roles']),
})

const editor = {
  isActive: true,
  roles: [
    {
      name: 'Editor',
      permissions: {
        collections: { posts: { read: true } },
        globals: {},
        register: {},
      },
    },
  ],
}

describe('API token grant delegation', () => {
  test.each([
    [
      'group, row, collapsible, array and tabs',
      (block: Block): Field => ({
        type: 'group',
        name: 'group',
        fields: [
          {
            type: 'row',
            fields: [
              {
                type: 'collapsible',
                label: 'Options',
                fields: [
                  {
                    type: 'array',
                    name: 'items',
                    fields: [
                      {
                        type: 'tabs',
                        tabs: [
                          { label: 'Other', fields: [] },
                          { name: 'details', fields: block.fields },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      }),
    ],
    [
      'inline blocks',
      (block: Block): Field => ({ type: 'blocks', name: 'content', blocks: [block] }),
    ],
    [
      'object block references',
      (block: Block): Field => ({
        type: 'blocks',
        name: 'content',
        blocks: [],
        blockReferences: [block],
      }),
    ],
    [
      'slug block references nested in an inline block',
      (block: Block): Field => ({
        type: 'blocks',
        name: 'content',
        blocks: [
          {
            slug: 'outer',
            fields: [{ type: 'blocks', name: 'inner', blocks: [], blockReferences: [block.slug] }],
          },
        ],
      }),
    ],
  ] as const)('scans %s for collection and global grant eligibility', (_, makeField) => {
    const callback = () => {
      throw new Error('Eligibility must not execute host callbacks')
    }
    const restricted: Block = {
      slug: 'restricted',
      fields: [{ type: 'text', name: 'note', access: { read: callback } }],
    }
    const ordinary: Block = { slug: 'ordinary', fields: [{ type: 'text', name: 'note' }] }
    const resources = [
      { slug: 'restricted', fields: [makeField(restricted)] },
      { slug: 'ordinary', fields: [makeField(ordinary)] },
    ]
    // A collection slug and a global slug must differ: requirements address resources by identifier alone.
    const catalog = buildPermissionCatalog({
      blocks: [restricted, ordinary],
      collections: resources,
      globals: resources.map((resource) => ({ ...resource, slug: `global-${resource.slug}` })),
    })
    const superAdmin = {
      isActive: true,
      roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }],
    }
    for (const section of ['collections', 'globals'] as const) {
      const kind = section === 'collections' ? 'collection' : 'global'
      const id = (name: string) => (section === 'globals' ? `global-${name}` : name)
      expect(catalogResource(catalog, kind, id('restricted'))?.machine).toBe('unsafe')
      expect(catalogResource(catalog, kind, id('ordinary'))?.machine).toBe('eligible')
      const previous = { [section]: { [id('restricted')]: { update: true } } }
      expect(() => assertApiTokenPermissionsAssignable(previous, {}, superAdmin, catalog)).toThrow(
        API_TOKEN_PERMS_UNSAFE_HOST_ACCESS
      )
      expect(() =>
        assertApiTokenPermissionsAssignable({}, previous, superAdmin, catalog)
      ).not.toThrow()
      expect(() =>
        assertApiTokenPermissionsAssignable(
          { [section]: { [id('ordinary')]: { read: true } } },
          {},
          superAdmin,
          catalog
        )
      ).not.toThrow()
    }
  })

  test('a grant filed under the wrong resource kind is unknown, never resolved by identifier', () => {
    const superAdmin = {
      isActive: true,
      roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }],
    }
    for (const permissions of [
      { collections: { settings: { read: true } } },
      { globals: { posts: { read: true } } },
      { register: { posts: { read: true } } },
    ]) {
      expect(() =>
        assertApiTokenPermissionsAssignable(permissions, {}, superAdmin, catalog)
      ).toThrow('API token permissions contain unknown grants')
    }
  })

  test('excludes a resource with an unresolved block reference', () => {
    const catalog = buildPermissionCatalog({
      collections: [
        {
          slug: 'unresolved',
          fields: [{ type: 'blocks', name: 'content', blocks: [], blockReferences: ['missing'] }],
        },
      ],
    })
    expect(catalogResource(catalog, 'collection', 'unresolved')?.machine).toBe('unsafe')
  })

  test('allows explicit grants within the actor ceiling', () => {
    expect(() =>
      assertApiTokenPermissionsAssignable(
        { collections: { posts: { read: true } } },
        {},
        editor,
        catalog
      )
    ).not.toThrow()
  })

  test('rejects new grants outside the actor ceiling but permits their removal', () => {
    expect(() =>
      assertApiTokenPermissionsAssignable(
        { collections: { posts: { read: true, update: true } } },
        {},
        editor,
        catalog
      )
    ).toThrow(API_TOKEN_PERMS_BEYOND_CEILING)
    expect(() =>
      assertApiTokenPermissionsAssignable(
        { collections: { posts: { read: true } } },
        { collections: { posts: { read: true, update: true } } },
        editor,
        catalog
      )
    ).not.toThrow()
  })

  test('rejects malformed grants and conditional host access', () => {
    expect(() =>
      assertApiTokenPermissionsAssignable(
        { collections: { posts: { read: 'yes' } } },
        {},
        editor,
        catalog
      )
    ).toThrow(API_TOKEN_PERMS_MALFORMED)
    expect(() =>
      assertApiTokenPermissionsAssignable(
        { collections: { conditional: { read: true } } },
        {},
        { isActive: true, roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }] },
        catalog
      )
    ).toThrow(API_TOKEN_PERMS_UNSAFE_HOST_ACCESS)
  })

  test('never permits Access Suite-owned collections or token delegation by machine principals', () => {
    expect(() =>
      assertApiTokenPermissionsAssignable(
        { collections: { roles: { read: true } } },
        {},
        { isActive: true, roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }] },
        catalog
      )
    ).toThrow()
    expect(() =>
      assertApiTokenPermissionsAssignable(
        { collections: { posts: { read: true } } },
        {},
        {
          collection: 'api-tokens',
          accessSuiteApiTokenPrincipal: true,
          isActive: true,
          permissions: { collections: { posts: { read: true } } },
        },
        catalog
      )
    ).toThrow(API_TOKEN_PERMS_BEYOND_CEILING)
  })
})

test('token grants use catalog field operations and retain restrictions when the entity is newly granted', () => {
  const blockCatalog = buildPermissionCatalog({
    blocks: [
      {
        slug: 'hero',
        fields: [
          { type: 'text', name: 'title' },
          { type: 'text', name: 'computed', virtual: true },
        ],
      },
    ],
    collections: [
      {
        slug: 'posts',
        fields: [{ type: 'blocks', name: 'body', blocks: [], blockReferences: ['hero'] }],
      },
    ],
  })
  const limited = {
    collections: { posts: { read: true, fields: { 'body.hero.title': { read: false } } } },
  }
  const actor = { roles: [{ permissions: limited }] }
  const wider = { collections: { posts: { read: true } } }
  expect(() => assertApiTokenPermissionsAssignable(limited, {}, actor, blockCatalog)).not.toThrow()
  expect(() => assertApiTokenPermissionsAssignable(wider, limited, actor, blockCatalog)).toThrow(
    API_TOKEN_PERMS_BEYOND_CEILING
  )
  expect(() =>
    assertApiTokenPermissionsAssignable(wider, limited, editor, blockCatalog)
  ).not.toThrow()
  expect(() => assertApiTokenPermissionsAssignable({}, wider, actor, blockCatalog)).not.toThrow()
  expect(() =>
    assertApiTokenPermissionsAssignable(
      {
        collections: {
          posts: { update: true, fields: { 'body.hero.computed': { update: true } } },
        },
      },
      {},
      { roles: [{ pasSystemRole: 'super-admin' }] },
      blockCatalog
    )
  ).toThrow(/unknown grants/)
})
