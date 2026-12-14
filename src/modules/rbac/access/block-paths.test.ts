import { expect, test } from 'bun:test'
import type { Block, Field, TextField } from 'payload'
import { type MatrixFieldTreeNode, matrixFieldTree } from '../../../core/permissions/shape'
import { buildPermissionCatalog } from '../../../core/rbac/permission-catalog'
import { applyRbacFieldAccess } from './apply-field-access'
import { createPermissionEvaluator } from './permission-requirements'

const card: Block = {
  slug: 'card',
  fields: [
    {
      type: 'tabs',
      tabs: [
        { label: 'Main', fields: [{ type: 'text', name: 'title' }] },
        {
          name: 'meta',
          fields: [
            {
              type: 'array',
              name: 'links',
              fields: [
                { type: 'group', name: 'details', fields: [{ type: 'email', name: 'email' }] },
              ],
            },
          ],
        },
      ],
    },
  ],
}
const empty: Block = { slug: 'empty', fields: [] }
const path = 'layout.card.meta.links.details.email'
const options = { kind: 'collections', slug: 'pages', packageOwned: false } as const

function paths(nodes: MatrixFieldTreeNode[]): string[] {
  return nodes.flatMap((node) => [
    ...(node.entry ? [node.entry.path] : []),
    ...paths(node.children),
  ])
}

test('block paths agree across the matrix, catalog and callbacks regardless of order or reference form', async () => {
  for (const field of [
    { type: 'blocks', name: 'layout', blocks: [empty, card] },
    { type: 'blocks', name: 'layout', blocks: [], blockReferences: [card, empty] },
    { type: 'blocks', name: 'layout', blocks: [], blockReferences: ['card'] },
  ] as Field[]) {
    const catalog = buildPermissionCatalog({
      blocks: [card],
      collections: [{ slug: 'pages', fields: [field] }],
    })
    const can = createPermissionEvaluator(catalog)
    const wrapped = applyRbacFieldAccess({
      ...options,
      fields: [field],
      blocks: new Map([['card', card]]),
    })
    const matrix = matrixFieldTree(wrapped as never)
    const expected = [
      'layout',
      'layout.card.title',
      'layout.card.meta.links',
      'layout.card.meta.links.details',
      path,
    ]
    expect(paths(matrix.tree)).toEqual(expected)
    expect([...catalog.get('pages')!.fields.keys()]).toEqual(expected)
    const container = wrapped![0] as Extract<Field, { type: 'blocks' }>
    const copy = (container.blockReferences ?? container.blocks).find(
      (b) => typeof b !== 'string' && b.slug === 'card'
    ) as Block
    const tabs = copy.fields[0] as Extract<Field, { type: 'tabs' }>
    const links = tabs.tabs[1]!.fields[0] as Extract<Field, { type: 'array' }>
    const group = links.fields[0] as Extract<Field, { type: 'group' }>
    const leaf = group.fields[0] as TextField
    for (const op of ['read', 'create', 'update'] as const) {
      for (const [restriction, allowed] of [
        ['', true],
        ['layout', false],
        ['layout.card.meta.links', false],
        [path, false],
      ] as const) {
        const fields = restriction ? { [restriction]: { [op]: false } } : {}
        const user = {
          roles: [{ permissions: { collections: { pages: { [op]: true, fields } } } }],
        }
        expect(can(user, { pages: { [op]: [path] } })).toBe(allowed)
        expect(await leaf.access![op]!({ req: { user } } as never)).toBe(allowed)
      }
    }
  }
  expect(card.fields[0]).not.toHaveProperty('access')
})
