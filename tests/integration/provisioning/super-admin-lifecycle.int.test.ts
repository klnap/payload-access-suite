import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { getAccessSuite } from '@klnap/payload-access-suite'
import { bootstrapSuperAdmin } from '../../../src/modules/bootstrap/services/bootstrap-super-admin'
import { ensureSuperAdminRole } from '../../../src/modules/bootstrap/services/ensure-super-admin-role'
import { getAccessSuiteHandler } from '../../../src/payload/context/access-suite-surface'
import {
  createEditorRole,
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../helpers/rbac-int-payload'

const password = 'Super-admin-integration-9x!'
const origin = 'http://rbac-int.test'

function cookieFrom(response: Response): string {
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith('session_token='))
  if (!cookie) throw new Error('Expected the Better Auth session cookie')
  return cookie.split(';', 1)[0]!
}

describe.skipIf(!intDatabaseConfigured)('Super Admin role lifecycle (postgres)', () => {
  let handle: RbacIntHandle
  let bootstrap: Awaited<ReturnType<typeof bootstrapSuperAdmin>>

  beforeAll(async () => {
    handle = await createRbacIntPayload()
  })

  afterAll(async () => {
    await handle?.destroy()
  })

  beforeEach(async () => {
    await handle.reset()
    bootstrap = await bootstrapSuperAdmin(handle.payload, {
      email: 'initial-super-admin@rbac-int.test',
      password,
      firstName: 'Initial',
      lastName: 'Administrator',
    })
  })

  it('grants and revokes protected membership while retaining ordinary roles', async () => {
    const api = getAccessSuite(handle.payload)
    const ordinaryRoleId = await createEditorRole(handle.payload, {
      articles: { read: true },
    })
    const user = await api.users.create({
      email: 'additional-super-admin@rbac-int.test',
      firstName: 'Additional',
      lastName: 'Administrator',
      roleIds: [ordinaryRoleId],
      skipInvite: true,
    })
    if (!('id' in user)) throw new Error('Expected the provisioned user ID')

    const systemRole = await handle.payload.findByID({
      collection: 'roles',
      id: bootstrap.roleId,
      depth: 0,
      overrideAccess: true,
    })
    expect(systemRole).toMatchObject({ name: 'Super Admin', pasSystemRole: 'super-admin' })

    await api.users.setRoles({
      userId: user.id,
      roleIds: [ordinaryRoleId, bootstrap.roleId],
    })
    const elevated = await handle.payload.findByID({
      collection: 'users',
      id: user.id,
      depth: 1,
      overrideAccess: true,
    })
    expect(elevated).not.toHaveProperty('isSuperAdmin')
    expect(api.permissions.isSuperAdmin(elevated as never)).toBe(true)
    expect(api.permissions.can(elevated as never, { articles: { read: true } })).toBe(true)
    expect(api.permissions.can(elevated as never, { unknownCollection: { read: true } })).toBe(
      false
    )

    await api.users.setRoles({ userId: user.id, roleIds: [ordinaryRoleId] })
    const revoked = await handle.payload.findByID({
      collection: 'users',
      id: user.id,
      depth: 1,
      overrideAccess: true,
    })
    expect(api.permissions.isSuperAdmin(revoked as never)).toBe(false)
    expect(api.permissions.can(revoked as never, { articles: { read: true } })).toBe(true)
  })

  it('initializes one immutable system role', async () => {
    await handle.reset()
    const [first, second] = await Promise.all([
      ensureSuperAdminRole(handle.payload),
      ensureSuperAdminRole(handle.payload),
    ])
    expect(second.id).toBe(first.id)
    expect([first.created, second.created].filter(Boolean)).toHaveLength(1)

    await expect(
      handle.payload.update({
        collection: 'roles',
        id: first.id,
        data: { name: 'Renamed' } as never,
        overrideAccess: true,
      })
    ).rejects.toThrow()

    await expect(
      handle.payload.create({
        collection: 'roles',
        data: {
          name: 'Another Super Admin',
          pasSystemRole: 'super-admin',
          permissions: { collections: {}, globals: {}, register: {} },
        } as never,
        overrideAccess: true,
      })
    ).rejects.toThrow()
  })

  it('refuses system membership through an ordinary administrator update', async () => {
    const api = getAccessSuite(handle.payload)
    const adminRoleId = await createEditorRole(handle.payload, {
      users: { read: true, create: true, update: true, delete: true },
      roles: { read: true, create: true, update: true, delete: true },
      articles: { read: true, create: true, update: true, delete: true, publish: true },
      pages: { read: true, create: true, update: true, delete: true, publish: true },
      posts: { read: true, create: true, update: true, delete: true, publish: true },
    })
    const [actor, target] = await Promise.all([
      api.users.create({
        email: 'ordinary-admin@rbac-int.test',
        firstName: 'Ordinary',
        lastName: 'Administrator',
        roleIds: [adminRoleId],
        skipInvite: true,
      }),
      api.users.create({
        email: 'ordinary-target@rbac-int.test',
        firstName: 'Ordinary',
        lastName: 'Target',
        roleIds: [adminRoleId],
        skipInvite: true,
      }),
    ])
    if (!('id' in actor) || !('id' in target)) throw new Error('Expected provisioned user IDs')
    const actorRecord = await handle.payload.findByID({
      collection: 'users',
      id: actor.id,
      depth: 1,
      overrideAccess: true,
    })

    await expect(
      handle.payload.update({
        collection: 'users',
        id: target.id,
        data: { roles: [bootstrap.roleId] },
        user: actorRecord,
        overrideAccess: false,
      })
    ).rejects.toThrow()
  })

  it('keeps at least one active Super Admin across concurrent revocations', async () => {
    const api = getAccessSuite(handle.payload)
    const ordinaryRoleId = await createEditorRole(handle.payload)
    const roleId = bootstrap.roleId
    await api.users.setRoles({
      userId: bootstrap.userId,
      roleIds: [ordinaryRoleId, roleId],
    })
    const user = await api.users.create({
      email: 'second-super-admin@rbac-int.test',
      firstName: 'Second',
      lastName: 'Administrator',
      roleIds: [ordinaryRoleId],
      skipInvite: true,
    })
    if (!('id' in user)) throw new Error('Expected the provisioned user ID')
    await api.users.setRoles({
      userId: user.id,
      roleIds: [ordinaryRoleId, roleId],
    })

    const results = await Promise.allSettled([
      api.users.setRoles({ userId: bootstrap.userId, roleIds: [ordinaryRoleId] }),
      api.users.setRoles({ userId: user.id, roleIds: [ordinaryRoleId] }),
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)

    const users = await handle.payload.find({
      collection: 'users',
      where: { roles: { contains: roleId } },
      limit: 10,
      pagination: false,
      depth: 0,
      overrideAccess: true,
    })
    expect(users.docs).toHaveLength(1)
    expect(users.docs[0]?.isActive).not.toBe(false)
  })

  it('invalidates an existing session after Super Admin membership changes', async () => {
    const api = getAccessSuite(handle.payload)
    const ordinaryRoleId = await createEditorRole(handle.payload, {
      articles: { read: true },
    })
    const user = await api.users.create({
      email: 'session-super-admin@rbac-int.test',
      firstName: 'Session',
      lastName: 'Administrator',
      roleIds: [ordinaryRoleId],
      skipInvite: true,
    })
    if (!('id' in user)) throw new Error('Expected the provisioned user ID')
    await api.passwords.set({ userId: user.id, password })

    const handler = getAccessSuiteHandler(handle.payload)
    const signIn = async () =>
      handler(
        new Request(`${origin}/api/access-suite/auth/sign-in/email`, {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'session-super-admin@rbac-int.test', password }),
        })
      )
    const initialLogin = await signIn()
    expect(initialLogin.status).toBe(200)
    const initialCookie = cookieFrom(initialLogin)
    expect(
      (await handle.payload.auth({ headers: new Headers({ cookie: initialCookie }) })).user
    ).toMatchObject({ id: user.id })

    await api.users.setRoles({
      userId: user.id,
      roleIds: [ordinaryRoleId, bootstrap.roleId],
    })
    expect(
      (await handle.payload.auth({ headers: new Headers({ cookie: initialCookie }) })).user
    ).toBeNull()

    const elevatedLogin = await signIn()
    expect(elevatedLogin.status).toBe(200)
    const elevatedCookie = cookieFrom(elevatedLogin)
    const elevatedAuth = await handle.payload.auth({
      headers: new Headers({ cookie: elevatedCookie }),
    })
    expect(api.permissions.isSuperAdmin(elevatedAuth.user as never)).toBe(true)

    await api.users.setRoles({ userId: user.id, roleIds: [ordinaryRoleId] })
    expect(
      (await handle.payload.auth({ headers: new Headers({ cookie: elevatedCookie }) })).user
    ).toBeNull()
    const currentUser = await handle.payload.findByID({
      collection: 'users',
      id: user.id,
      depth: 1,
      overrideAccess: true,
    })
    expect(api.permissions.isSuperAdmin(currentUser as never)).toBe(false)
    expect(api.permissions.can(currentUser as never, { articles: { read: true } })).toBe(true)
  })

  it('serializes a concurrent deactivation and deletion of two Super Admins', async () => {
    const api = getAccessSuite(handle.payload)
    const ordinaryRoleId = await createEditorRole(handle.payload)
    const systemRoleId = bootstrap.roleId
    await api.users.setRoles({
      userId: bootstrap.userId,
      roleIds: [ordinaryRoleId, systemRoleId],
    })
    const second = await api.users.create({
      email: 'lifecycle-super-admin@rbac-int.test',
      firstName: 'Lifecycle',
      lastName: 'Administrator',
      roleIds: [ordinaryRoleId],
      skipInvite: true,
    })
    if (!('id' in second)) throw new Error('Expected the provisioned user ID')
    await api.users.setRoles({
      userId: second.id,
      roleIds: [ordinaryRoleId, systemRoleId],
    })

    const results = await Promise.allSettled([
      handle.payload.update({
        collection: 'users',
        id: bootstrap.userId,
        data: { isActive: false },
        overrideAccess: true,
      }),
      api.users.delete({ userId: second.id }),
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)

    const active = await handle.payload.find({
      collection: 'users',
      where: {
        and: [
          { roles: { contains: systemRoleId } },
          { isActive: { equals: true } },
          { provisioningStatus: { equals: 'none' } },
        ],
      },
      limit: 10,
      pagination: false,
      depth: 0,
      overrideAccess: true,
    })
    expect(active.docs).toHaveLength(1)
  })
})
