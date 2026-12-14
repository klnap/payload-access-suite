import { describe, expect, test } from 'bun:test'
import { isPayloadPublishMutation, wrapGlobalAccess, wrapModelAccess } from './can'

const req = { query: {} } as never

describe('isPayloadPublishMutation covers every _status representation', () => {
  test('string published is a publish', () => {
    expect(isPayloadPublishMutation({ req, data: { _status: 'published' } })).toBe(true)
  })

  test('per-locale object requesting published in any locale is a publish', () => {
    expect(isPayloadPublishMutation({ req, data: { _status: { en: 'published' } } })).toBe(true)
    expect(
      isPayloadPublishMutation({ req, data: { _status: { de: 'draft', en: 'published' } } })
    ).toBe(true)
  })

  test('draft saves are not publishes', () => {
    expect(isPayloadPublishMutation({ req, data: { _status: 'draft' } })).toBe(false)
    expect(isPayloadPublishMutation({ req, data: { _status: { en: 'draft' } } })).toBe(false)
    expect(isPayloadPublishMutation({ req, data: {} })).toBe(false)
  })

  test('publish query flags are still publishes', () => {
    expect(
      isPayloadPublishMutation({ req: { query: { publishAllLocales: 'true' } } as never })
    ).toBe(true)
  })
})

describe('wrapModelAccess refuses object-valued publish for update-only users', () => {
  const updateOnlyUser = {
    id: 'u1',
    isActive: true,
    provisioningStatus: 'none',
    authChannel: 'ba-admin-session',
    roles: [
      { id: 'r1', name: 'Writer', permissions: { collections: { posts: { update: true } } } },
    ],
  }
  const access = wrapModelAccess({ collection: 'posts', op: 'update' })

  test('object-valued _status published is refused without the publish grant', async () => {
    const result = await access({
      req: { user: updateOnlyUser, query: {} },
      data: { _status: { en: 'published' } },
    } as never)
    expect(result).toBe(false)
  })

  test('a draft save is still allowed for an update-only user', async () => {
    const result = await access({
      req: { user: updateOnlyUser, query: {} },
      data: { _status: { en: 'draft' } },
    } as never)
    expect(result).toBe(true)
  })
})

describe('plain writes publish on drafts-enabled collections', () => {
  const writer = {
    id: 'u1',
    isActive: true,
    provisioningStatus: 'none',
    authChannel: 'ba-admin-session',
    roles: [
      { id: 'r1', name: 'Writer', permissions: { collections: { posts: { update: true } } } },
    ],
  }
  const publisher = {
    id: 'u2',
    isActive: true,
    provisioningStatus: 'none',
    authChannel: 'ba-admin-session',
    roles: [
      {
        id: 'r2',
        name: 'Publisher',
        permissions: { collections: { posts: { update: true, publish: true } } },
      },
    ],
  }
  const drafted = wrapModelAccess({ collection: 'posts', op: 'update', drafts: true })
  const plain = wrapModelAccess({ collection: 'posts', op: 'update', drafts: false })
  const run = (
    access: ReturnType<typeof wrapModelAccess>,
    user: unknown,
    query: Record<string, unknown>
  ) => access({ req: { user, query }, data: {} } as never)

  test('update-only user: plain write refused, draft save allowed', async () => {
    expect(await run(drafted, writer, {})).toBe(false)
    expect(await run(drafted, writer, { draft: 'true' })).toBe(true)
    expect(await run(drafted, writer, { draft: true })).toBe(true)
  })

  test('a publish grant allows a plain write', async () => {
    expect(await run(drafted, publisher, {})).toBe(true)
  })

  test('collections without drafts are unaffected by the draft flag', async () => {
    expect(await run(plain, writer, {})).toBe(true)
  })

  test('the publish query flag still needs publish, even on a draft save', async () => {
    expect(await run(drafted, writer, { draft: 'true', publishAllLocales: 'true' })).toBe(false)
  })

  test('a plain global write needs publish on drafts-enabled globals', async () => {
    const globalAccess = wrapGlobalAccess({ global: 'site', op: 'update', drafts: true })
    const globalWriter = {
      ...writer,
      roles: [{ id: 'r3', name: 'G', permissions: { globals: { site: { update: true } } } }],
    }
    expect(await run(globalAccess, globalWriter, {})).toBe(false)
    expect(await run(globalAccess, globalWriter, { draft: 'true' })).toBe(true)
  })
})
