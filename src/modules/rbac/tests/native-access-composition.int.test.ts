import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { getAccessSuite } from '@klnap/payload-access-suite'
import { handleEndpoints } from 'payload'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { BA_ADMIN_SESSION_CHANNEL } from '../../../better-auth/security/admin-session'

describe.skipIf(!intDatabaseConfigured)('native access composition (postgres)', () => {
  let handle: RbacIntHandle
  let human: Record<string, unknown>

  beforeAll(async () => {
    handle = await createRbacIntPayload({ publicConditional: true })
  })

  afterAll(async () => {
    await handle?.destroy()
  })

  beforeEach(async () => {
    await handle.reset()

    const role = await handle.payload.create({
      collection: 'roles',
      data: {
        name: `PublicWhereReader-${randomBytes(3).toString('hex')}`,
        permissions: {
          collections: { articles: { read: true } },
          globals: {},
          register: {},
        },
      },
      overrideAccess: true,
    })
    const created = await getAccessSuite(handle.payload).users.create({
      email: `native-access-${randomBytes(4).toString('hex')}@rbac-int.test`,
      firstName: 'Native',
      lastName: 'Access Reader',
      roleIds: [String(role.id)],

      skipInvite: true,
    })
    const user = await handle.payload.findByID({
      collection: 'users',
      id: created.id,
      depth: 1,
      overrideAccess: true,
    })
    human = {
      ...(user as Record<string, unknown>),
      authChannel: BA_ADMIN_SESSION_CHANNEL,
      isActive: true,
    }

    await handle.payload.create({
      collection: 'articles',
      data: { title: 'Public', public: true },
      overrideAccess: true,
    })
    await handle.payload.create({
      collection: 'articles',
      data: { title: 'Private', public: false },
      overrideAccess: true,
    })
  })

  it('preserves conditional native Where access for anonymous REST requests', async () => {
    const response = await handleEndpoints({
      config: handle.payload.config,
      payloadInstanceCacheKey: handle.cacheKey,
      request: new Request('http://rbac-int.test/api/articles?limit=10'),
    })

    expect(response.status).toBe(200)
    const body = (await response.json()) as { docs: Array<{ title: string }> }
    expect(body.docs.map(({ title }) => title)).toEqual(['Public'])
  })

  it('combines a human Access Suite grant with the native document filter', async () => {
    const result = await handle.payload.find({
      collection: 'articles',
      user: human as never,
      overrideAccess: false,
    })

    expect(result.docs.map(({ title }) => title)).toEqual(['Public'])
  })

  it('keeps omitted global access private to anonymous callers', async () => {
    await expect(
      handle.payload.findGlobal({
        slug: 'site-settings',
        user: null,
        overrideAccess: false,
      })
    ).rejects.toThrow()
  })
})
