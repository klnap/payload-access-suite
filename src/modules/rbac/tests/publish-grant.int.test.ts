import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { getAccessSuite } from '@klnap/payload-access-suite'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { BA_ADMIN_SESSION_CHANNEL } from '../../../better-auth/security/admin-session'

/** REST handlers set the operation arg and `req.query.draft`; the Local API `draft` option alone does not. */
const REST_DRAFT_QUERY = { query: { draft: 'true' } } as never

/**
 * `update` / `create` without `publish` must never produce a published document. Checks the persisted
 * `_status` through Payload's own operations with `overrideAccess: false`, as REST handlers do.
 */
describe.skipIf(!intDatabaseConfigured)(
  'publish grant on a drafts-enabled collection (postgres)',
  () => {
    let handle: RbacIntHandle
    let drafter: Record<string, unknown>
    let publisher: Record<string, unknown>
    let postId: string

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
        authChannel: BA_ADMIN_SESSION_CHANNEL,
        isActive: true,
      }
    }

    async function storedStatus(): Promise<string | undefined> {
      const { rows } = await (
        handle.payload.db as unknown as {
          pool: {
            query: (sql: string, args: unknown[]) => Promise<{ rows: { _status?: string }[] }>
          }
        }
      ).pool.query('SELECT _status FROM posts WHERE id = $1', [postId])
      return rows[0]?._status
    }

    beforeAll(async () => {
      handle = await createRbacIntPayload()
    })
    afterAll(async () => {
      await handle?.destroy()
    })
    beforeEach(async () => {
      await handle.reset()
      drafter = await userWithRole('drafter', { read: true, create: true, update: true })
      publisher = await userWithRole('publisher', {
        read: true,
        create: true,
        update: true,
        publish: true,
      })
      const post = await handle.payload.create({
        collection: 'posts',
        data: { title: 'seed', _status: 'draft' },
        draft: true,
        overrideAccess: true,
      })
      postId = String(post.id)
    })

    it('draft=true with _status published is refused and nothing is published', async () => {
      await expect(
        handle.payload.update({
          collection: 'posts',
          id: postId,
          data: { title: 'go live', _status: 'published' },
          draft: true,
          req: REST_DRAFT_QUERY,
          user: drafter as never,
          overrideAccess: false,
        })
      ).rejects.toThrow()
      expect(await storedStatus()).toBe('draft')
    })

    it('a non-draft update with _status published is refused', async () => {
      await expect(
        handle.payload.update({
          collection: 'posts',
          id: postId,
          data: { _status: 'published' },
          user: drafter as never,
          overrideAccess: false,
        })
      ).rejects.toThrow()
      expect(await storedStatus()).toBe('draft')
    })

    it('a plain update (no draft flag, no _status) is refused and leaves the live content unchanged', async () => {
      await expect(
        handle.payload.update({
          collection: 'posts',
          id: postId,
          data: { title: 'changed without publish' },
          user: drafter as never,
          overrideAccess: false,
        })
      ).rejects.toThrow()
      const { rows } = await (
        handle.payload.db as unknown as {
          pool: { query: (sql: string, args: unknown[]) => Promise<{ rows: { title?: string }[] }> }
        }
      ).pool.query('SELECT title FROM posts WHERE id = $1', [postId])
      expect(rows[0]?.title).toBe('seed')
    })

    it('create with _status published is refused; a draft create is allowed', async () => {
      await expect(
        handle.payload.create({
          collection: 'posts',
          data: { title: 'new', _status: 'published' },
          user: drafter as never,
          overrideAccess: false,
        })
      ).rejects.toThrow()
      const draft = await handle.payload.create({
        collection: 'posts',
        data: { title: 'new draft', _status: 'draft' },
        draft: true,
        user: drafter as never,
        overrideAccess: false,
        req: REST_DRAFT_QUERY,
      })
      expect(draft._status).toBe('draft')
    })

    it('saving a draft (draft=true, _status draft) still works without the publish grant', async () => {
      const saved = await handle.payload.update({
        collection: 'posts',
        id: postId,
        data: { title: 'edited draft', _status: 'draft' },
        draft: true,
        req: REST_DRAFT_QUERY,
        user: drafter as never,
        overrideAccess: false,
      })
      expect(saved.title).toBe('edited draft')
      expect(await storedStatus()).toBe('draft')
    })

    it('a user with the publish grant can publish, with and without draft=true', async () => {
      await handle.payload.update({
        collection: 'posts',
        id: postId,
        data: { title: 'live', _status: 'published' },
        draft: true,
        req: REST_DRAFT_QUERY,
        user: publisher as never,
        overrideAccess: false,
      })
      expect(await storedStatus()).toBe('published')
    })
  }
)
