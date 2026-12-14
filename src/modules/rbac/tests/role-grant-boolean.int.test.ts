import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { randomBytes } from 'node:crypto'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { bootstrapSuperAdmin } from '../../bootstrap/services/bootstrap-super-admin'

/** Role permission writes must be boolean grants; a truthy string is refused at the write boundary. */
describe.skipIf(!intDatabaseConfigured)('role grant values are boolean (postgres)', () => {
  let handle: RbacIntHandle

  beforeAll(async () => {
    handle = await createRbacIntPayload()
  })
  afterAll(async () => {
    await handle?.destroy()
  })
  beforeEach(async () => {
    await handle.reset()
  })

  it('refuses a truthy string grant on create', async () => {
    await expect(
      handle.payload.create({
        collection: 'roles',
        data: {
          name: `str-${randomBytes(3).toString('hex')}`,
          permissions: { collections: { posts: { update: 'yes' } }, globals: {}, register: {} },
        },
        overrideAccess: true,
      })
    ).rejects.toThrow(/must be true or false/)
  })

  it('refuses a truthy string grant on update and leaves the stored role unchanged', async () => {
    const role = await handle.payload.create({
      collection: 'roles',
      data: {
        name: `upd-${randomBytes(3).toString('hex')}`,
        permissions: { collections: { posts: { read: true } }, globals: {}, register: {} },
      },
      overrideAccess: true,
    })
    await expect(
      handle.payload.update({
        collection: 'roles',
        id: role.id,
        data: {
          permissions: { collections: { posts: { update: 'yes' } }, globals: {}, register: {} },
        },
        overrideAccess: true,
      })
    ).rejects.toThrow(/must be true or false/)
    const after = await handle.payload.findByID({
      collection: 'roles',
      id: role.id,
      overrideAccess: true,
    })
    expect(
      (after.permissions as { collections?: { posts?: { update?: unknown } } }).collections?.posts
        ?.update
    ).toBeUndefined()
  })

  it('still stores a boolean grant', async () => {
    const role = await handle.payload.create({
      collection: 'roles',
      data: {
        name: `bool-${randomBytes(3).toString('hex')}`,
        permissions: {
          collections: { posts: { read: true, update: false } },
          globals: {},
          register: {},
        },
      },
      overrideAccess: true,
    })
    expect(role.id).toBeDefined()
  })

  it('allows ordinary role updates with Payload’s empty system identity', async () => {
    const superAdmin = await bootstrapSuperAdmin(handle.payload, {
      firstName: 'Super Admin',
      lastName: 'Tester',
      email: `super-admin-${randomBytes(4).toString('hex')}@rbac-int.test`,
      password: 'Synthetic-SuperAdmin-Password-1!',
    })
    const role = await handle.payload.create({
      collection: 'roles',
      data: {
        name: `ordinary-${randomBytes(3).toString('hex')}`,
        permissions: { collections: {}, globals: {}, register: {} },
      },
      overrideAccess: true,
    })

    const updated = await handle.payload.update({
      collection: 'roles',
      id: role.id,
      data: {
        description: 'Updated ordinary role',
        pasSystemRole: null,
      },
      user: (await handle.payload.findByID({
        collection: 'users',
        id: superAdmin.userId,
        depth: 1,
        overrideAccess: true,
      })) as never,
      overrideAccess: true,
    })

    expect(updated.description).toBe('Updated ordinary role')
    expect(updated.pasSystemRole).toBeNull()
  })

  it('still refuses an attempted SuperAdmin identity marker assignment', async () => {
    const role = await handle.payload.create({
      collection: 'roles',
      data: {
        name: `marker-${randomBytes(3).toString('hex')}`,
        permissions: { collections: {}, globals: {}, register: {} },
      },
      overrideAccess: true,
    })

    await expect(
      handle.payload.update({
        collection: 'roles',
        id: role.id,
        data: { pasSystemRole: 'super-admin' },
        overrideAccess: true,
      })
    ).rejects.toThrow('This system role is protected')

    const after = await handle.payload.findByID({
      collection: 'roles',
      id: role.id,
      overrideAccess: true,
    })
    expect(after.pasSystemRole).toBeNull()
  })
})
