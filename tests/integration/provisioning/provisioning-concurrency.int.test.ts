import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { getAccessSuite } from '@klnap/payload-access-suite'
import { extractPool } from '../../../src/database/postgres/pg-host'
import {
  createEditorRole,
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../helpers/rbac-int-payload'

describe.skipIf(!intDatabaseConfigured)('createSharedUser concurrency (postgres)', () => {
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

  it('same idempotencyKey yields one user and consistent id', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const idempotencyKey = `idem-${randomBytes(8).toString('hex')}`
    const email = `provision-${randomBytes(4).toString('hex')}@rbac-int.test`

    const [a, b] = await Promise.allSettled([
      api.users.create({
        email,
        firstName: 'Provisioned',
        lastName: 'User',
        roleIds: [roleId],

        idempotencyKey,
        skipInvite: true,
      }),
      api.users.create({
        email,
        firstName: 'Provisioned',
        lastName: 'User',
        roleIds: [roleId],

        idempotencyKey,
        skipInvite: true,
      }),
    ])

    const ids = new Set<string>()
    for (const result of [a, b]) {
      if (result.status === 'fulfilled') {
        ids.add(result.value.id)
      }
    }
    expect(a.status).toBe('fulfilled')
    expect(b.status).toBe('fulfilled')
    expect(ids.size).toBe(1)

    const users = await handle.payload.find({
      collection: 'users',
      where: { email: { equals: email } },
      limit: 5,
      depth: 0,
      overrideAccess: true,
    })
    expect(users.totalDocs).toBe(1)

    const user = users.docs[0] as {
      provisioningStatus?: string
      isActive?: boolean
      roles?: string[]
    }
    expect(user.provisioningStatus).toBe('none')
    expect(user.isActive).toBe(true)
    expect(user.roles?.map(String)).toContain(roleId)
  })

  it('scopes a retry key across concurrent emails and rejects changed name, grants and mode', async () => {
    const { payload } = handle
    const api = getAccessSuite(payload)
    const role = await createEditorRole(payload)
    const other = await payload.create({ collection: 'roles', data: { name: 'Other role' } })
    const input = {
      email: 'idem-winner@example.test',
      firstName: 'Winner',
      lastName: 'Tester',
      roleIds: [role],
      idempotencyKey: 'one-operation',
      skipInvite: true as const,
    }
    const results = await Promise.allSettled([
      api.users.create(input),
      api.users.create({ ...input, email: 'idem-other@example.test' }),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const failed = results.find((r) => r.status === 'rejected')
    expect(failed?.reason.message).toBe('idempotency hash mismatch')
    const winner =
      results[0]?.status === 'fulfilled' ? input : { ...input, email: 'idem-other@example.test' }
    await expect(api.users.create({ ...winner, roleIds: [other.id] })).rejects.toThrow(
      'idempotency hash mismatch'
    )
    await expect(
      api.users.create({ ...winner, firstName: 'Changed', lastName: 'Tester' })
    ).rejects.toThrow('idempotency hash mismatch')
    await expect(api.users.create({ ...winner, skipInvite: false } as never)).rejects.toThrow(
      'require skipInvite'
    )
    await expect(api.users.create({ ...winner, id: randomUUID() } as never)).rejects.toThrow(
      'provide only one'
    )
    const stored = await payload.find({
      collection: 'users',
      where: { email: { in: [input.email, 'idem-other@example.test'] } },
    })
    expect(stored.totalDocs).toBe(1)
  })

  it('resumes a legacy explicit ID using its stored fingerprint and preserves opaque keyed records', async () => {
    const { payload } = handle
    const api = getAccessSuite(payload)
    const role = await createEditorRole(payload)
    const id = randomUUID()
    const input = {
      email: 'legacy-id@example.test',
      firstName: 'Legacy',
      lastName: 'Tester',
      roleIds: [role],
      skipInvite: true as const,
    }
    expect(await api.users.create({ ...input, id })).toMatchObject({ id })
    const legacy = createHash('sha256').update(`system:test:userId:${id}`).digest('hex')
    const pool = extractPool(payload)
    await pool.query(
      "UPDATE users SET provisioning_operation_id = $1, provisioning_status = 'provisioning', is_active = false WHERE id = $2",
      [legacy, id]
    )
    await expect(
      api.users.create({ ...input, idempotencyKey: 'unknown-legacy-key' })
    ).rejects.toThrow('Legacy caller-scoped provisioning record exists')
    await expect(
      api.users.create({ ...input, id, firstName: 'Different', lastName: 'Tester' })
    ).rejects.toThrow('idempotency hash mismatch')
    expect(await api.users.create({ ...input, id })).toMatchObject({ id })
    const { rows } = await pool.query(
      'SELECT provisioning_operation_id, provisioning_status, is_active FROM users WHERE id = $1',
      [id]
    )
    expect(rows).toEqual([
      { provisioning_operation_id: legacy, provisioning_status: 'none', is_active: true },
    ])
  })
})
