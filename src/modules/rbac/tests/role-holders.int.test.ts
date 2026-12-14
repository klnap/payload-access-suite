import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { getAccessSuite } from '@klnap/payload-access-suite'
import type { PayloadRequest } from 'payload'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { loadUserIdsHoldingRoles } from '../../users/services/load-user-ids-holding-roles'
import { roleUsersCountAfterRead } from '../hooks/role-users-count-after-read.hook'

const hex = () => randomUUID().slice(0, 8)

describe.skipIf(!intDatabaseConfigured)('role holders and counts (postgres)', () => {
  let handle: RbacIntHandle
  let roleA: string
  let roleB: string
  let multi: string
  let single: string

  async function role(name: string) {
    const doc = await handle.payload.create({
      collection: 'roles',
      data: {
        name: `${name}-${hex()}`,
        permissions: { collections: {}, globals: {}, register: {} },
      },
      overrideAccess: true,
    })
    return String(doc.id)
  }

  async function userWith(roleIds: string[]) {
    const user = await getAccessSuite(handle.payload).users.create({
      email: `holder-${hex()}@rbac-int.test`,
      firstName: 'Holder',
      lastName: 'Tester',
      roleIds,

      skipInvite: true,
    })
    return String((user as { id: string }).id)
  }

  const req = () => ({ payload: handle.payload, context: {} }) as unknown as PayloadRequest

  beforeAll(async () => {
    handle = await createRbacIntPayload()
  })

  afterAll(async () => {
    await handle?.destroy()
  })

  beforeEach(async () => {
    await handle.reset()
    roleA = await role('A')
    roleB = await role('B')
    multi = await userWith([roleA, roleB])
    single = await userWith([roleA])
  })

  it('finds a user holding several roles once, for any of them', async () => {
    expect((await loadUserIdsHoldingRoles(req(), 'users', [roleB])).sort()).toEqual([multi])
    const both = await loadUserIdsHoldingRoles(req(), 'users', [roleA, roleB])
    expect(both.sort()).toEqual([multi, single].sort())
  })

  it('returns nothing for no roles or for a role nobody holds', async () => {
    expect(await loadUserIdsHoldingRoles(req(), 'users', [])).toEqual([])
    expect(await loadUserIdsHoldingRoles(req(), 'users', [await role('Unused')])).toEqual([])
  })

  it('counts every holder of a role, multi-role users included', async () => {
    const count = (id: string) =>
      roleUsersCountAfterRead({ data: { id }, req: req() } as never) as Promise<number>
    expect(await count(roleA)).toBe(2)
    expect(await count(roleB)).toBe(1)
  })
})
