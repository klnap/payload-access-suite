import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { getAccessSuite } from '@klnap/payload-access-suite'
import { createLocalReq } from 'payload'
import {
  createEditorRole,
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { BA_ADMIN_SESSION_CHANNEL } from '../../../better-auth/security/admin-session'

const restricted = { read: true, fields: { secret: { read: false } } }
const wide = { collections: { articles: { read: true } } }

describe.skipIf(!intDatabaseConfigured)('inherited field delegation (postgres)', () => {
  let handle: RbacIntHandle
  let user: Record<string, unknown>
  beforeAll(async () => {
    handle = await createRbacIntPayload({ apiTokens: true })
    const { payload } = handle
    const role = await payload.create({
      collection: 'roles',
      data: {
        name: 'Limited manager',
        permissions: {
          collections: {
            articles: restricted,
            roles: { read: true, create: true, update: true },
            users: { read: true, update: true },
            'api-tokens': { read: true, create: true, update: true },
          },
        },
      },
    })
    const actor = await getAccessSuite(payload).users.create({
      email: 'field-manager@example.test',
      firstName: 'Limited',
      lastName: 'Manager',
      roleIds: [String(role.id)],
      skipInvite: true,
    })
    user = {
      ...(await payload.findByID({ collection: 'users', id: actor.id, depth: 1 })),
      collection: 'users',
      authChannel: BA_ADMIN_SESSION_CHANNEL,
    }
  })
  afterAll(async () => {
    await handle?.destroy()
  })

  it('refuses creation without the restriction and retains it on a refused update', async () => {
    const { payload } = handle
    const article = await payload.create({
      collection: 'articles',
      data: { title: 'Public', secret: 'Confidential' },
    })
    const result = await payload.findByID({
      collection: 'articles',
      id: article.id,
      user,
      overrideAccess: false,
    })
    expect(result.secret).toBeUndefined()
    const create = (name: string, permissions: unknown) =>
      payload.create({
        collection: 'roles',
        data: { name, permissions },
        user,
        overrideAccess: false,
      })
    const role = await create('Same scope', { collections: { articles: restricted } })
    await expect(create('Too wide', wide)).rejects.toThrow(/beyond your own/)
    await expect(
      payload.update({
        collection: 'roles',
        id: role.id,
        data: { permissions: wide },
        user,
        overrideAccess: false,
      })
    ).rejects.toThrow(/beyond your own/)
    const stored = await payload.findByID({ collection: 'roles', id: role.id })
    expect(stored.permissions.collections.articles).toEqual(restricted)
  })
  it('refuses assignment of an existing broader role', async () => {
    const { payload } = handle
    const base = await createEditorRole(payload)
    const broader = await createEditorRole(payload, wide.collections)
    const target = await getAccessSuite(payload).users.create({
      email: 'field-target@example.test',
      firstName: 'Test',
      lastName: 'Target',
      roleIds: [base],
      skipInvite: true,
    })
    await expect(
      payload.update({
        collection: 'users',
        id: target.id,
        data: { roles: [broader] },
        user,
        overrideAccess: false,
      })
    ).rejects.toThrow(/beyond your own/)
    expect(
      (await payload.findByID({ collection: 'users', id: target.id, depth: 0 })).roles
    ).toEqual([base])
  })
  it('treats removing a token field denial as a new grant', async () => {
    const { payload } = handle
    const issue = (name: string, permissions: unknown) =>
      payload.create({
        collection: 'api-tokens',
        data: { name, permissions },
        user,
        overrideAccess: false,
        context: { accessSuiteApiTokenIssue: true },
      })
    await expect(issue('Too wide', wide)).rejects.toThrow(/beyond your own/)
    const token = await issue('Restricted', { collections: { articles: restricted } })
    await expect(
      payload.update({
        collection: 'api-tokens',
        id: token.id,
        data: { permissions: wide },
        user,
        overrideAccess: false,
      })
    ).rejects.toThrow(/beyond your own/)
    expect(
      (await payload.findByID({ collection: 'api-tokens', id: token.id })).permissions.collections
        .articles
    ).toEqual(restricted)
  })

  it('checks remaining roles when removing a role that supplied a denial', async () => {
    const { payload } = handle
    const broader = await createEditorRole(payload, wide.collections)
    const limit = await payload.create({
      collection: 'roles',
      data: { name: 'Limit', permissions: { collections: { articles: restricted } } },
    })
    const target = await getAccessSuite(payload).users.create({
      email: 'field-combination@example.test',
      firstName: 'Test',
      lastName: 'Combination',
      roleIds: [broader, String(limit.id)],
      skipInvite: true,
    })
    await expect(
      payload.update({
        collection: 'users',
        id: target.id,
        data: { roles: [broader] },
        user,
        overrideAccess: false,
      })
    ).rejects.toThrow(/beyond your own/)
  })
  it('refreshes an already populated actor after an authorized role edit on the same request', async () => {
    const { payload } = handle
    const req = await createLocalReq({ user }, payload)
    const role = user.roles[0]
    const read = () => payload.collections.articles.config.access.read({ req })
    expect(await read()).toBe(true)
    await payload.update({
      collection: 'roles',
      id: role.id,
      data: { permissions: { collections: { roles: { read: true, update: true } } } },
      req,
      overrideAccess: false,
    })
    expect(await read()).toBe(false)
  })
})
