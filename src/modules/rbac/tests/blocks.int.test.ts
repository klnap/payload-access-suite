import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { accessSuite, getAccessSuite } from '@klnap/payload-access-suite'
import type { Block, Field } from 'payload'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  PAS_INT_SECRET,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { createApiToken } from '../../api-tokens/domain/api-token'

const shared: Block = {
  slug: 'card',
  fields: [
    { type: 'text', name: 'title' },
    { type: 'text', name: 'note' },
  ],
}
const cards = (name: string): Field => ({
  name,
  type: 'blocks',
  blocks: [],
  blockReferences: ['card'],
})
const card = { blockType: 'card', title: 'public', note: 'private' }
const fields = {
  'left.card.note': { read: false, create: false, update: false },
  'right.card.note': { read: true },
}
const permissions = { collections: { layouts: { create: true, update: true, read: true, fields } } }

describe.skipIf(!intDatabaseConfigured)('block field policies on PostgreSQL', () => {
  let handle: RbacIntHandle
  beforeAll(async () => {
    const install = accessSuite({ secret: PAS_INT_SECRET, apiTokens: true })
    handle = await createRbacIntPayload({
      apiTokens: true,
      accessSuitePlugin: (config) =>
        install({
          ...config,
          blocks: [shared],
          collections: [
            ...(config.collections ?? []),
            {
              slug: 'layouts',
              fields: [cards('left'), cards('right')],
            },
            {
              slug: 'features',
              fields: [
                {
                  type: 'blocks',
                  name: 'body',
                  blocks: [
                    {
                      slug: 'banner',
                      fields: [
                        { type: 'text', name: 'internal', access: { read: () => false } },
                        cards('items'),
                      ],
                    },
                  ],
                },
              ],
            },
          ],
          globals: [...(config.globals ?? []), { slug: 'landing', fields: [cards('left')] }],
        }),
    })
  })
  afterAll(async () => {
    await handle?.destroy()
  })

  it('uses the persisted role for each occurrence without leaking policy across locations', async () => {
    const { payload } = handle
    const role = await payload.create({
      collection: 'roles',
      data: { name: 'Layout editor', permissions },
    })
    const user = { id: 'editor', collection: 'users', isActive: true, roles: [role] }
    const { can } = getAccessSuite(payload).permissions
    expect(can(user, { layouts: { read: ['left.card.note'] } })).toBe(false)
    expect(can(user, { layouts: { read: ['right.card.note', 'left.card.title'] } })).toBe(true)
    const doc = await payload.create({
      collection: 'layouts',
      data: { left: [card, card], right: [card] },
      user,
      overrideAccess: false,
    })
    const stored = await payload.findByID({ collection: 'layouts', id: doc.id })
    expect(stored.left).toHaveLength(2)
    for (const row of stored.left) expect(row.note ?? null).toBeNull()
    expect(stored.right[0].note).toBe('private')
    await payload.update({
      collection: 'layouts',
      id: doc.id,
      data: {
        left: stored.left.map((row: typeof card) => ({ ...row, title: 'changed', note: 'denied' })),
      },
      user,
      overrideAccess: false,
    })
    const updated = await payload.findByID({ collection: 'layouts', id: doc.id })
    for (const row of updated.left) {
      expect(row.title).toBe('changed')
      expect(row.note ?? null).toBeNull()
    }
  })

  it('enforces the same paths for an authenticated independent API token', async () => {
    const { payload } = handle
    const token = createApiToken(PAS_INT_SECRET)
    await payload.db.create({
      collection: 'api-tokens',
      data: {
        name: 'layout test',
        tokenDigest: token.digest,
        permissions,
        createdBy: 'test',
        createdByLabel: 'test',
      },
    })
    const { user } = await payload.auth({
      headers: new Headers({ authorization: `Bearer ${token.token}` }),
    })
    expect(user?.collection).toBe('api-tokens')
    const doc = await payload.create({
      collection: 'layouts',
      data: { left: [card, card], right: [card] },
    })
    const result = await payload.findByID({
      collection: 'layouts',
      id: doc.id,
      user,
      overrideAccess: false,
    })
    expect(result.left).toHaveLength(2)
    for (const row of result.left) expect(row.note).toBeUndefined()
    expect(result.right[0].note).toBe('private')
  })

  it('honors native access, nested restrictions, inherited reads and global paths', async () => {
    const { payload } = handle
    const doc = await payload.create({
      collection: 'features',
      data: { body: [{ blockType: 'banner', internal: 'denied', items: [card] }] },
    })
    const user = {
      id: 'editor',
      collection: 'users',
      roles: [
        {
          permissions: {
            collections: {
              features: { read: true, fields: { 'body.banner.items.card.note': { read: false } } },
            },
            globals: { landing: { read: true, fields } },
          },
        },
      ],
    }
    const result = await payload.findByID({
      collection: 'features',
      id: doc.id,
      user,
      overrideAccess: false,
    })
    expect(result.body[0].internal).toBeUndefined()
    expect(result.body[0].items[0].note).toBeUndefined()
    expect(result.body[0].items[0].title).toBe('public')
    await payload.updateGlobal({ slug: 'landing', data: { left: [card] } })
    const global = await payload.findGlobal({ slug: 'landing', user, overrideAccess: false })
    expect(global.left[0].title).toBe('public')
    expect(global.left[0].note).toBeUndefined()
  })
})
