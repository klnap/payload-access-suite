import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { getAccessSuite } from '@klnap/payload-access-suite'
import {
  createEditorRole,
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { BA_ADMIN_SESSION_CHANNEL } from '../../../better-auth/security/admin-session'
import { bootstrapSuperAdmin } from '../../bootstrap/services/bootstrap-super-admin'

describe.skipIf(!intDatabaseConfigured)('fresh actor ceilings (postgres)', () => {
  let handle: RbacIntHandle
  let concurrentHandle: RbacIntHandle

  beforeAll(async () => {
    handle = await createRbacIntPayload()
    concurrentHandle = await createRbacIntPayload({ resetOnCreate: false, pushSchema: false })
  })

  afterAll(async () => {
    await Promise.all([handle?.destroy(), concurrentHandle?.destroy()])
  })

  beforeEach(async () => {
    await handle.reset()
  })

  it('does not use a stale role snapshot to expand another role', async () => {
    const root = await bootstrapSuperAdmin(handle.payload, {
      email: 'fresh-ceiling-root@rbac-int.test',
      password: 'Aa1!aaaaaaaaaa',
      firstName: 'Fresh',
      lastName: 'Ceiling SuperAdmin',
    })
    const actorRoleId = await createEditorRole(handle.payload, {
      roles: { read: true, create: true, update: true },
      users: { read: true, update: true },
      posts: { read: true },
    })
    const actor = (await getAccessSuite(handle.payload).users.create({
      email: 'fresh-ceiling-actor@rbac-int.test',
      firstName: 'Fresh',
      lastName: 'Ceiling Actor',
      roleIds: [actorRoleId],

      skipInvite: true,
    })) as { id: string | number }

    // This is the role snapshot already present on a request authenticated before demotion.
    const staleActor = await handle.payload.findByID({
      collection: 'users',
      id: actor.id,
      depth: 1,
      overrideAccess: true,
    })

    await handle.payload.update({
      collection: 'roles',
      id: actorRoleId,
      data: {
        permissions: {
          collections: {
            roles: { read: true, create: true, update: true },
            users: { read: true, update: true },
          },
          globals: {},
          register: {},
        },
      },
      user: (await handle.payload.findByID({
        collection: 'users',
        id: root.userId,
        depth: 1,
        overrideAccess: true,
      })) as never,
      overrideAccess: true,
    })

    const targetRoleId = await createEditorRole(handle.payload)
    await expect(
      handle.payload.update({
        collection: 'roles',
        id: targetRoleId,
        data: {
          permissions: { collections: { posts: { read: true } }, globals: {}, register: {} },
        },
        user: { ...(staleActor as object), authChannel: BA_ADMIN_SESSION_CHANNEL } as never,
        overrideAccess: false,
      })
    ).rejects.toThrow('Cannot grant permissions beyond your own')

    const targetRole = await handle.payload.findByID({
      collection: 'roles',
      id: targetRoleId,
      depth: 0,
      overrideAccess: true,
    })
    expect(targetRole.permissions).toEqual({ collections: {}, globals: {}, register: {} })

    const assignableRoleId = await createEditorRole(handle.payload, {
      posts: { read: true },
    })
    const baseRoleId = await createEditorRole(handle.payload)
    const targetUser = (await getAccessSuite(handle.payload).users.create({
      email: 'fresh-ceiling-target@rbac-int.test',
      firstName: 'Fresh',
      lastName: 'Ceiling Target',
      roleIds: [baseRoleId],

      skipInvite: true,
    })) as { id: string | number }
    await expect(
      handle.payload.update({
        collection: 'users',
        id: targetUser.id,
        data: { roles: [assignableRoleId] },
        user: { ...(staleActor as object), authChannel: BA_ADMIN_SESSION_CHANNEL } as never,
        overrideAccess: false,
      })
    ).rejects.toThrow('Cannot invite with a role that has permissions beyond your own')

    const afterAssignment = (await handle.payload.findByID({
      collection: 'users',
      id: targetUser.id,
      depth: 1,
      overrideAccess: true,
    })) as { roles?: Array<{ id?: string | number }> }
    expect(afterAssignment.roles?.map((role) => String(role.id))).toEqual([baseRoleId])
  })

  it('linearizes an overlapping role grant change and role assignment at the completed grant check', async () => {
    const root = await bootstrapSuperAdmin(handle.payload, {
      email: 'role-race-super-admin@rbac-int.test',
      password: 'Aa1!aaaaaaaaaa',
      firstName: 'Role',
      lastName: 'Race SuperAdmin',
    })
    const actorRoleId = await createEditorRole(handle.payload, {
      roles: { read: true, update: true },
      users: { read: true, update: true },
      posts: { read: true },
    })
    const actor = (await getAccessSuite(handle.payload).users.create({
      email: 'role-race-actor@rbac-int.test',
      firstName: 'Role',
      lastName: 'Race Actor',
      roleIds: [actorRoleId],

      skipInvite: true,
    })) as { id: string | number }
    const targetRoleId = await createEditorRole(handle.payload, { posts: { read: true } })
    const target = (await getAccessSuite(handle.payload).users.create({
      email: 'role-race-target@rbac-int.test',
      firstName: 'Role',
      lastName: 'Race Target',
      roleIds: [actorRoleId],

      skipInvite: true,
    })) as { id: string | number }
    const actorUser = {
      ...(await handle.payload.findByID({
        collection: 'users',
        id: actor.id,
        depth: 1,
        overrideAccess: true,
      })),
      authChannel: BA_ADMIN_SESSION_CHANNEL,
    } as never
    const superAdminUser = {
      ...(await handle.payload.findByID({
        collection: 'users',
        id: root.userId,
        depth: 1,
        overrideAccess: true,
      })),
      authChannel: BA_ADMIN_SESSION_CHANNEL,
    }

    let readRole!: () => void
    let releaseAssignment!: () => void
    const roleRead = new Promise<void>((resolve) => {
      readRole = resolve
    })
    const assignmentMayContinue = new Promise<void>((resolve) => {
      releaseAssignment = resolve
    })
    let paused = false
    const originalFindByID = handle.payload.findByID.bind(handle.payload)
    const payloadWithBarrier = handle.payload as unknown as {
      findByID: (args: Record<string, unknown>) => Promise<unknown>
    }
    payloadWithBarrier.findByID = async (args) => {
      const result = await (originalFindByID as (args: never) => Promise<unknown>)(args as never)
      if (!paused && args.collection === 'roles' && String(args.id) === targetRoleId) {
        paused = true
        readRole()
        await assignmentMayContinue
      }
      return result
    }

    try {
      const assignment = handle.payload.update({
        collection: 'users',
        id: target.id,
        data: { roles: [targetRoleId] },
        user: actorUser,
        overrideAccess: false,
      })
      await roleRead

      // The superAdmin grant update commits while the assignment is paused after its real role read.
      await concurrentHandle.payload.update({
        collection: 'roles',
        id: targetRoleId,
        data: {
          permissions: {
            collections: { posts: { read: true, create: true } },
            globals: {},
            register: {},
          },
        },
        user: superAdminUser as never,
        overrideAccess: false,
      })
      releaseAssignment()
      await assignment
    } finally {
      releaseAssignment()
      payloadWithBarrier.findByID = originalFindByID as never
    }

    const persistedRole = await handle.payload.findByID({
      collection: 'roles',
      id: targetRoleId,
      depth: 0,
      overrideAccess: true,
    })
    const persistedTarget = await handle.payload.findByID({
      collection: 'users',
      id: target.id,
      depth: 0,
      overrideAccess: true,
    })
    expect(persistedRole.permissions).toEqual({
      collections: { posts: { read: true, create: true } },
      globals: {},
      register: {},
    })
    expect(
      persistedTarget.roles.map((role: string | { id: string | number }) =>
        String(typeof role === 'string' ? role : role.id)
      )
    ).toContain(targetRoleId)

    // If the grant expansion commits before authorization starts, the updated role is above the
    // actor's current ceiling and must be rejected; role changes never bypass assignment checks.
    const afterRace = (await getAccessSuite(handle.payload).users.create({
      email: 'role-race-after-target@rbac-int.test',
      firstName: 'Role',
      lastName: 'Race After Target',
      roleIds: [actorRoleId],

      skipInvite: true,
    })) as { id: string | number }
    await expect(
      handle.payload.update({
        collection: 'users',
        id: afterRace.id,
        data: { roles: [targetRoleId] },
        user: actorUser,
        overrideAccess: false,
      })
    ).rejects.toThrow('Cannot invite with a role that has permissions beyond your own')
    const rejectedTarget = await handle.payload.findByID({
      collection: 'users',
      id: afterRace.id,
      depth: 0,
      overrideAccess: true,
    })
    expect(
      rejectedTarget.roles.map((role: string | { id: string | number }) =>
        String(typeof role === 'string' ? role : role.id)
      )
    ).toEqual([actorRoleId])
  })
})
