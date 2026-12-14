import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { getAccessSuite } from '@klnap/payload-access-suite'
import { handleEndpoints } from 'payload'
import {
  createEditorRole,
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { extractPool } from '../../../database/postgres/pg-host'
import { ACCESS_SUITE_AUTH_ROUTES } from '../../../shared/paths/auth-routes'
import { bootstrapSuperAdmin } from '../../bootstrap/services/bootstrap-super-admin'
import { deniedUserDataFields } from '../index'

const email = (label: string) => `${label}-${randomBytes(4).toString('hex')}@rbac-int.test`
const profile = { badge: 'B-100', phone: '555-0100', department: 'sales' as const }

type UserRow = Record<string, unknown> & { id: string | number }

describe.skipIf(!intDatabaseConfigured)('native user profile extensions (postgres)', () => {
  let handle: RbacIntHandle
  let roleId: string | number

  const users = async () =>
    (
      await handle.payload.find({
        collection: 'users',
        limit: 100,
        depth: 0,
        pagination: false,
        overrideAccess: true,
      })
    ).docs as UserRow[]
  const byEmail = async (address: string) => (await users()).find((u) => u.email === address)
  const rowCount = async (table: string) =>
    Number(
      (await extractPool(handle.payload).query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n
    )

  beforeAll(async () => {
    handle = await createRbacIntPayload({ extendedUsers: true })
  })
  afterAll(async () => {
    await handle?.destroy()
  })
  beforeEach(async () => {
    await handle.reset()
    roleId = await createEditorRole(handle.payload)
  })

  it('direct provisioning stores names and application data through native Payload', async () => {
    const api = getAccessSuite(handle.payload)
    const address = email('direct')
    const created = await api.users.create({
      email: address,
      firstName: '  Zoë  ',
      lastName: "O'Brien-van  Berg",
      roleIds: [roleId],
      skipInvite: true,
      idempotencyKey: `k-${address}`,
      data: { ...profile, code: 'ab12', address: { city: 'Oslo' } },
    })
    const row = (await byEmail(address)) as UserRow
    expect(String((created as { id: unknown }).id)).toBe(String(row.id))
    expect(row).toMatchObject({
      firstName: 'Zoë',
      lastName: "O'Brien-van Berg",
      jobTitle: 'Contributor',
      badge: 'B-100',
      phone: '555-0100',
      department: 'sales',
      code: 'AB12',
      address: { city: 'Oslo' },
      isActive: true,
      provisioningStatus: 'none',
    })
    expect(row).not.toHaveProperty('fullName')
  })

  it('native validation rejects missing and invalid values and leaves nothing behind', async () => {
    const api = getAccessSuite(handle.payload)
    const base = { roleIds: [roleId], skipInvite: true as const }
    const missing = email('missing')
    await expect(
      api.users.create({
        ...base,
        email: missing,
        firstName: 'A',
        lastName: 'B',
        idempotencyKey: `k-${missing}`,
        data: { phone: '555' },
      })
    ).rejects.toThrow()
    const invalid = email('invalid')
    await expect(
      api.users.create({
        ...base,
        email: invalid,
        firstName: 'A',
        lastName: 'B',
        idempotencyKey: `k-${invalid}`,
        data: { badge: 'B-1', phone: 'invalid' },
      })
    ).rejects.toThrow()
    expect(await byEmail(missing)).toBeUndefined()
    expect(await byEmail(invalid)).toBeUndefined()
    expect(await rowCount('pas_accounts')).toBe(0)
  })

  it('refuses managed fields in application data, naming the field, and creates nothing', async () => {
    const api = getAccessSuite(handle.payload)
    for (const managed of [
      { roles: [roleId] },
      { isActive: true },
      { provisioningStatus: 'none' },
      { pasSessionGeneration: 'x' },
      { emailVerified: true },
      { firstName: 'Other' },
      { email: 'other@rbac-int.test' },
      { hash: 'x' },
      JSON.parse('{"__proto__":{"isActive":true}}'),
    ]) {
      const address = email('managed')
      await expect(
        api.users.create({
          email: address,
          firstName: 'A',
          lastName: 'B',
          roleIds: [roleId],
          skipInvite: true,
          idempotencyKey: `k-${address}`,
          data: { badge: 'B-1', ...managed },
        })
      ).rejects.toThrow(/managed by Access Suite|plain object/)
      expect(await byEmail(address)).toBeUndefined()
    }
    expect((Object.prototype as Record<string, unknown>).isActive).toBeUndefined()
  })

  it('names are required and normalized on every creation path', async () => {
    const api = getAccessSuite(handle.payload)
    for (const [firstName, lastName] of [
      ['', 'B'],
      ['A', '   '],
      ['  ', '\n'],
    ]) {
      await expect(
        api.users.create({
          email: email('names'),
          firstName,
          lastName,
          roleIds: [roleId],
          data: profile,
        })
      ).rejects.toThrow(/required/)
    }
    await expect(
      api.users.create({
        email: email('legacy'),
        firstName: 'A',
        lastName: 'B',
        fullName: 'A B',
        roleIds: [roleId],
        data: profile,
      } as never)
    ).rejects.toThrow('fullName is unsupported')
  })

  it('an idempotent retry with the same data returns the user; different data conflicts', async () => {
    const api = getAccessSuite(handle.payload)
    const address = email('retry')
    const input = {
      email: address,
      firstName: 'Retry',
      lastName: 'User',
      roleIds: [roleId],
      skipInvite: true as const,
      idempotencyKey: `k-${address}`,
      data: profile,
    }
    const first = (await api.users.create(input)) as { id: string | number }
    const again = (await api.users.create(input)) as { id: string | number }
    expect(String(again.id)).toBe(String(first.id))
    await expect(
      api.users.create({ ...input, data: { ...profile, badge: 'B-999' } })
    ).rejects.toThrow('idempotency hash mismatch')
    await expect(api.users.create({ ...input, lastName: 'Changed' })).rejects.toThrow(
      'idempotency hash mismatch'
    )
    expect(await users()).toHaveLength(1)
  })

  it('invitations validate application data when issued and apply it when accepted', async () => {
    const api = getAccessSuite(handle.payload)
    const address = email('invite')
    const invitationsBefore = await rowCount('invitations')
    await expect(
      api.users.create({ email: address, firstName: 'In', lastName: 'Vite', roleIds: [roleId] })
    ).rejects.toThrow()
    expect(await rowCount('invitations')).toBe(invitationsBefore)

    const issued = await api.users.create({
      email: address,
      firstName: 'In',
      lastName: 'Vitee',
      roleIds: [roleId],
      data: { ...profile, code: 'inv1' },
    })
    expect(await byEmail(address)).toBeUndefined()
    const stored = (await handle.payload.findByID({
      collection: 'invitations',
      id: (issued as { invitationId: string }).invitationId,
      depth: 0,
      overrideAccess: true,
    })) as Record<string, unknown>
    expect(stored).toMatchObject({ firstName: 'In', lastName: 'Vitee' })
    expect(JSON.stringify(issued)).not.toContain('B-100')
    const restricted = (await handle.payload
      .findByID({
        collection: 'invitations',
        id: (issued as { invitationId: string }).invitationId,
        depth: 0,
        overrideAccess: false,
        user: { id: 'x', roles: [], collection: 'users' } as never,
      })
      .catch(() => ({}))) as Record<string, unknown>
    expect(restricted).not.toHaveProperty('userData')

    const token = new URL((issued as { inviteUrl: string }).inviteUrl).searchParams.get('token')
    const response = await handleEndpoints({
      config: handle.payload.config,
      payloadInstanceCacheKey: handle.cacheKey,
      request: new Request(
        `http://rbac-int.test/api/access-suite/auth${ACCESS_SUITE_AUTH_ROUTES.invitations.accept}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            invitationId: (issued as { invitationId: string }).invitationId,
            token,
            password: 'Cc3!cccccccccc',
          }),
        }
      ),
    })
    expect(response.status).toBe(200)
    expect(await byEmail(address)).toMatchObject({
      firstName: 'In',
      lastName: 'Vitee',
      badge: 'B-100',
      code: 'INV1',
      isActive: true,
      provisioningStatus: 'none',
    })
  })

  it('the HTTP invitation path holds application data to the actor field-level create access', async () => {
    const actor = (user: Record<string, unknown>) =>
      ({ payload: handle.payload, user: { isActive: true, collection: 'users', ...user } }) as never
    const superAdmin = actor({
      authChannel: 'ba-admin-session',
      roles: [{ pasSystemRole: 'super-admin' }],
    })
    // The role-matrix grant and the host's own field access both apply: the SuperAdmin is held to the host callback.
    expect(
      await deniedUserDataFields(superAdmin, 'users', { badge: 'B-1', internalNote: 'x' })
    ).toEqual(['internalNote'])
    expect(await deniedUserDataFields(superAdmin, 'users', { badge: 'B-1' })).toEqual([])
    // An actor without a users grant may set neither.
    const nobody = actor({ authChannel: 'ba-admin-session', roles: [] })
    expect(await deniedUserDataFields(nobody, 'users', { badge: 'B-1', phone: 'x' })).toEqual([
      'badge',
      'phone',
    ])
  })

  it('application data survives role, password and session lifecycle operations', async () => {
    const api = getAccessSuite(handle.payload)
    const address = email('lifecycle')
    const created = (await api.users.create({
      email: address,
      firstName: 'Life',
      lastName: 'Cycle',
      roleIds: [roleId],
      skipInvite: true,
      idempotencyKey: `k-${address}`,
      data: profile,
    })) as { id: string | number }
    await api.passwords.set({ userId: created.id, password: 'Dd4!dddddddddd' })
    const before = (await byEmail(address)) as UserRow
    expect(before).toMatchObject({ badge: 'B-100', firstName: 'Life', lastName: 'Cycle' })
    const second = await createEditorRole(handle.payload)
    await handle.payload.update({
      collection: 'users',
      id: created.id,
      data: { roles: [roleId, second] },
      overrideAccess: true,
      context: { pasOp: 'USER_ROLES_UPDATE' },
    })
    expect(await byEmail(address)).toMatchObject({ badge: 'B-100', phone: '555-0100' })
  })

  it('the SuperAdmin password is stored trimmed, as it was verified', async () => {
    const result = await bootstrapSuperAdmin(handle.payload, {
      email: 'boot-trim@rbac-int.test',
      password: '  Aa1!aaaaaaaaaa  ',
      firstName: 'Boot',
      lastName: 'Trim',
      data: { badge: 'B-0' },
    })
    expect(
      await getAccessSuite(handle.payload).users.hasPasswordLogin({ userId: result.userId })
    ).toBe(true)
  })

  it('a weak SuperAdmin password fails before any SuperAdmin role or user exists', async () => {
    await expect(
      bootstrapSuperAdmin(handle.payload, {
        email: 'boot-weak@rbac-int.test',
        password: 'weak',
        firstName: 'Boot',
        lastName: 'Strap',
        data: { badge: 'B-0' },
      })
    ).rejects.toThrow()
    expect(await byEmail('boot-weak@rbac-int.test')).toBeUndefined()
    expect(await rowCount('roles')).toBe(1)
  })

  it('bootstrap supplies required application fields and rolls back on invalid data', async () => {
    await expect(
      bootstrapSuperAdmin(handle.payload, {
        email: 'boot-missing@rbac-int.test',
        password: 'Aa1!aaaaaaaaaa',
        firstName: 'Boot',
        lastName: 'Strap',
      })
    ).rejects.toThrow()
    expect(await byEmail('boot-missing@rbac-int.test')).toBeUndefined()
    await expect(
      bootstrapSuperAdmin(handle.payload, {
        email: 'boot-names@rbac-int.test',
        password: 'Aa1!aaaaaaaaaa',
        firstName: ' ',
        lastName: 'Strap',
        data: { badge: 'B-0' },
      })
    ).rejects.toThrow('firstName and lastName are required')
    const result = await bootstrapSuperAdmin(handle.payload, {
      email: 'boot-ok@rbac-int.test',
      password: 'Aa1!aaaaaaaaaa',
      firstName: 'Boot',
      lastName: 'Strap',
      data: { badge: 'B-0', department: 'support' },
    })
    expect(await byEmail('boot-ok@rbac-int.test')).toMatchObject({
      id: result.userId,
      firstName: 'Boot',
      lastName: 'Strap',
      badge: 'B-0',
      department: 'support',
      isActive: true,
    })
  })
})
