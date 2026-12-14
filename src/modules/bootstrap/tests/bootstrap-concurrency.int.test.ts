import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { getAccessSuite } from '@klnap/payload-access-suite'
import { createGate } from '../../../../tests/helpers/deterministic-gate'
import {
  createEditorRole,
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { extractPool } from '../../../database/postgres/pg-host'
import { getAccessSuiteHandler } from '../../../payload/context/access-suite-surface'
import { runWithInternalOperation } from '../../../payload/context/operation-als'
import { bootstrapSuperAdmin } from '../services/bootstrap-super-admin'
import { ensureSuperAdminRole } from '../services/ensure-super-admin-role'
import { hasSuperAdmin } from '../services/has-super-admin'

describe.skipIf(!intDatabaseConfigured)('bootstrapSuperAdmin concurrency (postgres)', () => {
  let handle: RbacIntHandle

  beforeAll(async () => {
    handle = await createRbacIntPayload()
  })

  afterAll(async () => {
    await handle?.destroy()
  })

  beforeEach(async () => {
    await handle.reset()
    expect(await hasSuperAdmin(handle.payload)).toBe(false)
  })

  it('allows only one SuperAdmin when two bootstraps race on different emails', async () => {
    const password = 'Aa1!aaaaaaaaaa'
    const [first, second] = await Promise.allSettled([
      bootstrapSuperAdmin(handle.payload, {
        email: 'root-a@rbac-int.test',
        password,
        firstName: 'Super Admin',
        lastName: 'A',
      }),
      bootstrapSuperAdmin(handle.payload, {
        email: 'root-b@rbac-int.test',
        password: 'Bb2!bbbbbbbbbb',
        firstName: 'Super Admin',
        lastName: 'B',
      }),
    ])

    const fulfilled = [first, second].filter((r) => r.status === 'fulfilled')
    const rejected = [first, second].filter((r) => r.status === 'rejected')
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    const err = rejected[0] as PromiseRejectedResult
    expect(String(err.reason)).toContain('already initialized')

    const rootRoles = await handle.payload.find({
      collection: 'roles',
      where: {
        and: [{ name: { equals: 'Super Admin' } }, { pasSystemRole: { equals: 'super-admin' } }],
      },
      limit: 5,
      depth: 0,
      overrideAccess: true,
    })
    expect(rootRoles.docs).toHaveLength(1)

    const superAdminRoleId = String(rootRoles.docs[0]!.id)
    const holders = await handle.payload.find({
      collection: 'users',
      where: { roles: { equals: superAdminRoleId } },
      limit: 5,
      depth: 0,
      overrideAccess: true,
    })
    expect(holders.totalDocs).toBe(1)
    expect(await hasSuperAdmin(handle.payload)).toBe(true)
  })

  it('keeps SuperAdmin assignment and authentication closed while bootstrap is provisioning', async () => {
    const email = 'super-admin-barrier@rbac-int.test'
    const password = 'Aa1!aaaaaaaaaa'
    const editorRoleId = await createEditorRole(handle.payload)
    const ordinary = await getAccessSuite(handle.payload).users.create({
      email: 'ordinary-super-admin-barrier@rbac-int.test',
      firstName: 'Ordinary',
      lastName: 'User',
      roleIds: [editorRoleId],

      skipInvite: true,
    })
    const ordinaryId = String(ordinary.id)
    const gate = createGate()
    const users = handle.payload.collections.users!.config
    let paused = false
    let superAdminUserId = ''
    const barrier = async ({ data, operation, originalDoc }: any) => {
      if (
        operation === 'update' &&
        originalDoc?.email === email &&
        originalDoc?.provisioningStatus === 'provisioning' &&
        data?.isActive === true &&
        data?.provisioningStatus === 'none' &&
        !paused
      ) {
        paused = true
        superAdminUserId = String(originalDoc.id)
        gate.markReached()
        await gate.gate
      }
      return data
    }
    users.hooks!.beforeChange!.push(barrier as never)

    const provisioning = bootstrapSuperAdmin(handle.payload, {
      email,
      password,
      firstName: 'Barrier',
      lastName: 'Super Admin',
    })
    try {
      await gate.reached

      const superAdminRoles = await handle.payload.find({
        collection: 'roles',
        where: {
          and: [{ name: { equals: 'Super Admin' } }, { pasSystemRole: { equals: 'super-admin' } }],
        },
        limit: 2,
        depth: 0,
        overrideAccess: true,
      })
      expect(superAdminRoles.docs).toHaveLength(1)
      const superAdminRoleId = String(superAdminRoles.docs[0]!.id)

      const stateConnection = await extractPool(handle.payload).connect()
      try {
        const state = await stateConnection.query(
          'SELECT is_active, provisioning_status FROM users WHERE id = $1',
          [superAdminUserId]
        )
        expect(state.rows).toEqual([{ is_active: false, provisioning_status: 'provisioning' }])
      } finally {
        stateConnection.release()
      }
      expect(
        await getAccessSuite(handle.payload).users.hasPasswordLogin({ userId: superAdminUserId })
      ).toBe(true)

      // These run while the bootstrap's persisted but inactive provisioning anchor exists.
      // Each request exercises Payload's real collection hooks and then we verify database state.
      await expect(
        handle.payload.create({
          collection: 'roles',
          data: {
            name: 'SuperAdmin Impostor',
            pasSystemRole: 'super-admin',
            permissions: {},
          },
          overrideAccess: true,
        })
      ).rejects.toThrow('This system role is protected')

      await expect(
        handle.payload.update({
          collection: 'roles',
          id: superAdminRoleId,
          data: { name: 'Renamed SuperAdmin' },
          overrideAccess: true,
        })
      ).rejects.toThrow('This system role is protected')

      await expect(
        handle.payload.delete({ collection: 'roles', id: superAdminRoleId, overrideAccess: true })
      ).rejects.toThrow('This system role is protected')

      const signIn = await getAccessSuiteHandler(handle.payload)(
        new Request('http://rbac-int.test/api/access-suite/auth/sign-in/email', {
          method: 'POST',
          headers: { origin: 'http://rbac-int.test', 'content-type': 'application/json' },
          body: JSON.stringify({ email, password }),
        })
      )
      expect(signIn.status).not.toBe(200)
      expect(
        signIn.headers.getSetCookie().some((cookie) => cookie.startsWith('session_token='))
      ).toBe(false)
    } finally {
      gate.release()
      users.hooks!.beforeChange = users.hooks!.beforeChange!.filter(
        (hook) => hook !== (barrier as never)
      )
      await provisioning.catch(() => undefined)
    }

    const superAdmin = await provisioning
    await expect(
      handle.payload.update({
        collection: 'users',
        id: ordinaryId,
        data: { roles: [superAdmin.roleId] },
        overrideAccess: true,
      })
    ).rejects.toThrow('authorized assignment')

    const roleCount = await extractPool(handle.payload).query(
      "SELECT count(*)::int AS count FROM roles WHERE pas_system_role = 'super-admin'"
    )
    expect(Number(roleCount.rows[0]?.count)).toBe(1)

    const holders = await handle.payload.find({
      collection: 'users',
      where: { roles: { contains: superAdmin.roleId } },
      limit: 5,
      pagination: false,
      depth: 0,
      overrideAccess: true,
    })
    expect(holders.docs.map((user) => String(user.id))).toEqual([superAdmin.userId])
    expect(await hasSuperAdmin(handle.payload)).toBe(true)

    const ordinaryAfter = await handle.payload.findByID({
      collection: 'users',
      id: ordinaryId,
      depth: 1,
      overrideAccess: true,
    })
    expect(
      (ordinaryAfter as { roles: Array<{ id: string | number }> }).roles.map((role) =>
        String(role.id)
      )
    ).toEqual([editorRoleId])

    const freshSignIn = await getAccessSuiteHandler(handle.payload)(
      new Request('http://rbac-int.test/api/access-suite/auth/sign-in/email', {
        method: 'POST',
        headers: { origin: 'http://rbac-int.test', 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
    )
    expect(freshSignIn.status).toBe(200)
    expect(
      freshSignIn.headers.getSetCookie().some((cookie) => cookie.startsWith('session_token='))
    ).toBe(true)
  })

  it('keeps a failed bootstrap inactive and resumes without replacing an existing credential', async () => {
    const pool = extractPool(handle.payload)
    await pool.query(`
      CREATE OR REPLACE FUNCTION access_suite_test_fail_root_credential()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'injected SuperAdmin credential failure';
      END
      $$`)
    await pool.query(`
      CREATE TRIGGER access_suite_test_fail_root_credential
      BEFORE INSERT ON pas_accounts
      FOR EACH ROW WHEN (NEW.provider_id = 'credential')
      EXECUTE FUNCTION access_suite_test_fail_root_credential()`)

    try {
      await expect(
        bootstrapSuperAdmin(handle.payload, {
          firstName: 'Super Admin',
          lastName: 'Tester',
          email: 'root-recovery@rbac-int.test',
          password: 'Aa1!aaaaaaaaaa',
        })
      ).rejects.toThrow()
    } finally {
      await pool.query(
        'DROP TRIGGER IF EXISTS access_suite_test_fail_root_credential ON pas_accounts'
      )
      await pool.query('DROP FUNCTION IF EXISTS access_suite_test_fail_root_credential()')
    }

    const pending = await handle.payload.find({
      collection: 'users',
      where: { email: { equals: 'root-recovery@rbac-int.test' } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    expect(pending.docs).toHaveLength(1)
    expect((pending.docs[0] as { isActive?: boolean }).isActive).toBe(false)
    expect((pending.docs[0] as { provisioningStatus?: string }).provisioningStatus).toBe(
      'provisioning'
    )
    expect(await hasSuperAdmin(handle.payload)).toBe(false)

    const recovered = await bootstrapSuperAdmin(handle.payload, {
      firstName: 'Super Admin',
      lastName: 'Tester',
      email: 'root-recovery@rbac-int.test',
      password: 'Bb2!bbbbbbbbbb',
    })
    expect(recovered.userId).toBe(String(pending.docs[0]!.id))
    expect(
      await getAccessSuite(handle.payload).users.hasPasswordLogin({ userId: recovered.userId })
    ).toBe(true)
    expect(await hasSuperAdmin(handle.payload)).toBe(true)
  })

  it('resumes an existing incomplete SuperAdmin anchor without allocating a new identity', async () => {
    const role = await ensureSuperAdminRole(handle.payload)
    const email = 'bootstrap-anchor-recovery@rbac-int.test'
    const firstName = email.split('@')[0]!
    const lastName = 'Recovery'
    const anchor = await runWithInternalOperation({ kind: 'BOOTSTRAP' }, async () =>
      getAccessSuite(handle.payload).users.create({
        email,
        firstName,
        lastName,
        roleIds: [role.id],

        skipInvite: true,
        idempotencyKey: `super-admin-bootstrap:${email}`,
      })
    )
    const anchorId = String((anchor as { id: string | number }).id)

    // Persist an incomplete anchor to verify the retry reuses it.
    await handle.payload.db.updateOne({
      collection: 'users',
      id: anchorId,
      data: { isActive: false, provisioningStatus: 'provisioning' },
    })
    expect(await hasSuperAdmin(handle.payload)).toBe(false)

    const recovered = await bootstrapSuperAdmin(handle.payload, {
      email,
      password: 'Aa1!aaaaaaaaaa',
      firstName,
      lastName,
    })
    expect(recovered.userId).toBe(anchorId)
    expect(recovered.credentialReused).toBe(false)
    expect(await hasSuperAdmin(handle.payload)).toBe(true)
  })

  it('fails closed for an initialized but inactive SuperAdmin instead of resetting credentials', async () => {
    const superAdmin = await bootstrapSuperAdmin(handle.payload, {
      firstName: 'Super Admin',
      lastName: 'Tester',
      email: 'inactive-super-admin@rbac-int.test',
      password: 'Aa1!aaaaaaaaaa',
    })
    await handle.payload.db.updateOne({
      collection: 'users',
      id: superAdmin.userId,
      data: { isActive: false },
    })

    await expect(
      bootstrapSuperAdmin(handle.payload, {
        firstName: 'Super Admin',
        lastName: 'Tester',
        email: 'inactive-super-admin@rbac-int.test',
        password: 'Bb2!bbbbbbbbbb',
      })
    ).rejects.toThrow('Super Admin state is inconsistent')
    const persisted = (await handle.payload.findByID({
      collection: 'users',
      id: superAdmin.userId,
      depth: 0,
      overrideAccess: true,
    })) as { isActive?: boolean }
    expect(persisted.isActive).toBe(false)
    expect(await hasSuperAdmin(handle.payload)).toBe(false)
  })

  it('resumes after activation failure only when the original password is supplied', async () => {
    const pool = extractPool(handle.payload)
    await pool.query(`
      CREATE OR REPLACE FUNCTION access_suite_test_fail_root_activation()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.provisioning_status = 'provisioning' AND NEW.provisioning_status = 'none' THEN
          RAISE EXCEPTION 'injected SuperAdmin activation failure';
        END IF;
        RETURN NEW;
      END
      $$`)
    await pool.query(`
      CREATE TRIGGER access_suite_test_fail_root_activation
      BEFORE UPDATE ON users
      FOR EACH ROW EXECUTE FUNCTION access_suite_test_fail_root_activation()`)

    try {
      await expect(
        bootstrapSuperAdmin(handle.payload, {
          firstName: 'Super Admin',
          lastName: 'Tester',
          email: 'root-activation-recovery@rbac-int.test',
          password: 'Aa1!aaaaaaaaaa',
        })
      ).rejects.toThrow()
    } finally {
      await pool.query('DROP TRIGGER IF EXISTS access_suite_test_fail_root_activation ON users')
      await pool.query('DROP FUNCTION IF EXISTS access_suite_test_fail_root_activation()')
    }

    const pending = await handle.payload.find({
      collection: 'users',
      where: { email: { equals: 'root-activation-recovery@rbac-int.test' } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    expect(pending.docs).toHaveLength(1)
    const userId = String(pending.docs[0]!.id)
    expect((pending.docs[0] as { isActive?: boolean }).isActive).toBe(false)
    expect(await getAccessSuite(handle.payload).users.hasPasswordLogin({ userId })).toBe(true)
    expect(await hasSuperAdmin(handle.payload)).toBe(false)

    await expect(
      bootstrapSuperAdmin(handle.payload, {
        firstName: 'Super Admin',
        lastName: 'Tester',
        email: 'root-activation-recovery@rbac-int.test',
        password: 'Cc3!cccccccccc',
      })
    ).rejects.toThrow('retry with the original password')
    expect(await hasSuperAdmin(handle.payload)).toBe(false)

    const recovered = await bootstrapSuperAdmin(handle.payload, {
      firstName: 'Super Admin',
      lastName: 'Tester',
      email: 'root-activation-recovery@rbac-int.test',
      password: 'Aa1!aaaaaaaaaa',
    })
    expect(recovered.userId).toBe(userId)
    expect(recovered.credentialReused).toBe(true)

    const login = await getAccessSuiteHandler(handle.payload)(
      new Request('http://rbac-int.test/api/access-suite/auth/sign-in/email', {
        method: 'POST',
        headers: { origin: 'http://rbac-int.test', 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'root-activation-recovery@rbac-int.test',
          password: 'Aa1!aaaaaaaaaa',
        }),
      })
    )
    expect(login.status).toBe(200)
    expect(login.headers.getSetCookie().some((cookie) => cookie.startsWith('session_token='))).toBe(
      true
    )
    expect(await hasSuperAdmin(handle.payload)).toBe(true)
  })
})
