/**
 * Localized `_status` publish authorization through Local API on a localized host (`localizeStatus`).
 * An object-valued `_status` that requests `published` for any locale needs the publish grant, and a draft
 * save of one locale never changes the live document in any locale.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { getAccessSuite } from '@klnap/payload-access-suite'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'

const REST_DRAFT_QUERY = { query: { draft: 'true' } } as never

describe.skipIf(!intDatabaseConfigured)(
  'localized _status publish authorization (postgres)',
  () => {
    let handle: RbacIntHandle
    let postId: string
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

    const liveTitle = async (locale: 'en' | 'pl') =>
      (
        (await handle.payload.findByID({
          collection: 'posts',
          id: postId,
          locale,
          draft: false,
          overrideAccess: true,
          depth: 0,
        })) as {
          title?: string
        }
      ).title

    beforeAll(async () => {
      handle = await createRbacIntPayload({ localized: true })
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
      // Seed each locale with a plain status for that locale call; the object form is the caller-supplied shape.
      const post = await handle.payload.create({
        collection: 'posts',
        data: { title: 'seed-en', _status: 'published' } as never,
        locale: 'en',
        overrideAccess: true,
      })
      postId = String(post.id)
      await handle.payload.update({
        collection: 'posts',
        id: postId,
        locale: 'pl',
        data: { title: 'seed-pl', _status: 'published' } as never,
        overrideAccess: true,
      })
    })

    // Payload rejects a locale-keyed `_status` object on write, so these two cases pass for that reason as well;
    // the publishSpecificLocale cases below are the ones that exercise Access Suite's publish decision.
    it('editor object _status published for en is refused and en stays live', async () => {
      await expect(
        handle.payload.update({
          collection: 'posts',
          id: postId,
          locale: 'en',
          data: { title: 'go-live', _status: { en: 'published' } } as never,
          user: editor as never,
          overrideAccess: false,
        })
      ).rejects.toThrow()
      expect(await liveTitle('en')).toBe('seed-en')
    })

    it('editor object _status published for pl is refused and pl stays live', async () => {
      await expect(
        handle.payload.update({
          collection: 'posts',
          id: postId,
          locale: 'pl',
          data: { title: 'go-live-pl', _status: { pl: 'published' } } as never,
          user: editor as never,
          overrideAccess: false,
        })
      ).rejects.toThrow()
      expect(await liveTitle('pl')).toBe('seed-pl')
    })

    it('editor draft save of en (draft=true, _status draft) never changes any live locale', async () => {
      await handle.payload.update({
        collection: 'posts',
        id: postId,
        locale: 'en',
        data: { title: 'draft-en', _status: { en: 'draft' } } as never,
        draft: true,
        req: REST_DRAFT_QUERY,
        user: editor as never,
        overrideAccess: false,
      })
      expect(await liveTitle('en')).toBe('seed-en')
      expect(await liveTitle('pl')).toBe('seed-pl')
    })

    it('editor publishSpecificLocale for en is refused and en stays live', async () => {
      await expect(
        handle.payload.update({
          collection: 'posts',
          id: postId,
          locale: 'en',
          data: { title: 'go-live', _status: 'published' } as never,
          publishSpecificLocale: 'en',
          user: editor as never,
          overrideAccess: false,
        } as never)
      ).rejects.toThrow()
      expect(await liveTitle('en')).toBe('seed-en')
    })

    it('publisher publishSpecificLocale for en changes en live and leaves pl alone', async () => {
      await handle.payload.update({
        collection: 'posts',
        id: postId,
        locale: 'en',
        data: { title: 'pub-en', _status: 'published' } as never,
        publishSpecificLocale: 'en',
        user: publisher as never,
        overrideAccess: false,
      } as never)
      expect(await liveTitle('en')).toBe('pub-en')
      expect(await liveTitle('pl')).toBe('seed-pl')
    })
  }
)
