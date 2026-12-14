/**
 * GraphQL update resolver, real Payload resolver code, real Access Suite access, real role-bearing users. The HTTP
 * layer only adds JWT authentication; the draft mapping and the access decision happen in these functions.
 * Records what GraphQL's `draft` argument does to the publish decision.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { getAccessSuite } from '@klnap/payload-access-suite'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'

const require = createRequire(import.meta.url)
const graphqlRoot = dirname(require.resolve('@payloadcms/graphql/package.json'))

type Resolver = (
  root: unknown,
  args: Record<string, unknown>,
  context: { req: unknown }
) => Promise<unknown>

describe.skipIf(!intDatabaseConfigured)(
  'GraphQL update resolver draft flag and publish grant (postgres)',
  () => {
    let handle: RbacIntHandle
    let postId: string
    let updateResolver: (collection: unknown) => Resolver
    let editor: Record<string, unknown>
    let publisher: Record<string, unknown>

    async function userWithRole(label: string, permissions: Record<string, boolean>) {
      const role = await handle.payload.create({
        collection: 'roles',
        data: {
          name: `${label}-${randomBytes(3).toString('hex')}`,
          permissions: { collections: { posts: permissions }, globals: {}, register: {} },
        },
        overrideAccess: true,
      })
      const created = await getAccessSuite(handle.payload).users.create({
        email: `${label}-${randomBytes(4).toString('hex')}@rbac-int.test`,
        firstName: label,
        lastName: 'Tester',
        roleIds: [String(role.id)],

        skipInvite: true,
      })
      const doc = await handle.payload.findByID({
        collection: 'users',
        id: created.id,
        depth: 1,
        overrideAccess: true,
      })
      return {
        ...(doc as Record<string, unknown>),
        authChannel: 'ba-admin-session',
        isActive: true,
      }
    }

    const title = async () =>
      (
        (await handle.payload.findByID({
          collection: 'posts',
          id: postId,
          overrideAccess: true,
          depth: 0,
          draft: false,
        })) as {
          title?: string
        }
      ).title

    /** The context a GraphQL request gets after Payload authenticates it. */
    const gqlContext = (user: Record<string, unknown>) => ({
      req: {
        payload: handle.payload,
        user,
        query: {},
        locale: undefined,
        fallbackLocale: undefined,
        transactionID: undefined,
        context: {},
        t: (key: string) => key,
        i18n: { t: (key: string) => key },
      },
    })

    beforeAll(async () => {
      handle = await createRbacIntPayload()
      const mod = await import(join(graphqlRoot, 'dist/resolvers/collections/update.js'))
      updateResolver = mod.updateResolver
    }, 120_000)

    afterAll(async () => {
      await handle?.destroy()
    })

    beforeEach(async () => {
      await handle.reset()
      editor = await userWithRole('editor', { read: true, create: true, update: true })
      publisher = await userWithRole('publisher', {
        read: true,
        create: true,
        update: true,
        publish: true,
      })
      const post = await handle.payload.create({
        collection: 'posts',
        data: { title: 'seed', _status: 'published' },
        overrideAccess: true,
      })
      postId = String(post.id)
    })

    const collection = () => handle.payload.collections.posts

    it('editor plain GraphQL update is refused and the live title stays', async () => {
      await expect(
        updateResolver(collection())(
          null,
          { id: postId, data: { title: 'g-plain' } },
          gqlContext(editor)
        )
      ).rejects.toThrow()
      expect(await title()).toBe('seed')
    })

    it('editor GraphQL update with draft: true never changes the live title', async () => {
      // Known Payload defect: the resolver maps `draft: true` to `req.query.draft = "false"`, so the access layer
      // sees a plain write, and an editor without `publish` is refused. Fails closed; editors cannot draft-save
      // through GraphQL until the resolver is fixed.
      await expect(
        updateResolver(collection())(
          null,
          { id: postId, draft: true, data: { title: 'g-draft' } },
          gqlContext(editor)
        )
      ).rejects.toThrow()
      expect(await title()).toBe('seed')
    })

    it('publisher GraphQL update with draft: true saves a draft and leaves the live title', async () => {
      // The resolver maps `draft: true` to `req.query.draft = "false"` (operator precedence in the resolver), so
      // the access layer sees a plain write and requires `publish`, which the publisher holds. The operation
      // still receives `draft: true` and stores a version, so the live document is unchanged.
      await updateResolver(collection())(
        null,
        { id: postId, draft: true, data: { title: 'g-pub-draft' } },
        gqlContext(publisher)
      )
      expect(await title()).toBe('seed')
    })

    it('editor publish through _status is refused', async () => {
      await expect(
        updateResolver(collection())(
          null,
          { id: postId, data: { title: 'g-status', _status: 'published' } },
          gqlContext(editor)
        )
      ).rejects.toThrow()
      expect(await title()).toBe('seed')
    })
  }
)
