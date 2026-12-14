import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { getAccessSuite } from '@klnap/payload-access-suite'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { BA_ADMIN_SESSION_CHANNEL } from '../../../better-auth/security/admin-session'
import { advisoryLockKey } from '../../../database/postgres/locks'
import { extractPool } from '../../../database/postgres/pg-host'
import { bootstrapSuperAdmin } from '../../bootstrap/services/bootstrap-super-admin'
import { revokeInvitationForRequest } from '../services/expiry/invitation-expire-revoke'

const hex = () => randomBytes(4).toString('hex')

async function waitForActivity(
  pool: ReturnType<typeof extractPool>,
  matches: (queries: string[]) => boolean
): Promise<boolean> {
  const deadline = Date.now() + 5_000
  while (Date.now() < deadline) {
    const { rows } = await pool.query(
      `SELECT query FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock' AND wait_event = 'advisory'`
    )
    if (matches(rows.map((row) => String(row.query)))) return true
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  return false
}

describe.skipIf(!intDatabaseConfigured)('invitation role ceiling on revoke (postgres)', () => {
  let handle: RbacIntHandle
  let juniorId: string
  let juniorActor: Record<string, unknown>
  let highInvitationId: string
  let lowInvitationId: string
  let highRoleId: string

  async function role(name: string, collections: Record<string, unknown>) {
    const doc = await handle.payload.create({
      collection: 'roles',
      data: { name: `${name}-${hex()}`, permissions: { collections, globals: {}, register: {} } },
      overrideAccess: true,
    })
    return String(doc.id)
  }

  async function invite(roleId: string) {
    const issued = await getAccessSuite(handle.payload).users.create({
      email: `inv-${hex()}@rbac-int.test`,
      firstName: 'Invitee',
      lastName: 'Tester',
      roleIds: [roleId],
    })
    return String((issued as { invitationId: string }).invitationId)
  }

  async function invitationStatus(id: string) {
    const doc = (await handle.payload.findByID({
      collection: 'invitations',
      id,
      depth: 0,
      overrideAccess: true,
      disableErrors: true,
    })) as { status?: string } | null
    return doc?.status ?? null
  }

  beforeAll(async () => {
    handle = await createRbacIntPayload()
  })

  afterAll(async () => {
    await handle?.destroy()
  })

  beforeEach(async () => {
    await handle.reset()
    // Junior may delete invitations, but only holds a narrow ceiling.
    const juniorRole = await role('Junior', { invitations: { read: true, delete: true } })
    const lowRole = await role('Viewer', { invitations: { read: true } })
    highRoleId = await role('Manager', {
      invitations: { read: true, create: true, delete: true },
      users: { read: true, update: true, delete: true },
    })

    const junior = await getAccessSuite(handle.payload).users.create({
      email: `junior-${hex()}@rbac-int.test`,
      firstName: 'Junior',
      lastName: 'Tester',
      roleIds: [juniorRole],

      skipInvite: true,
    })
    juniorId = String((junior as { id: string }).id)
    const juniorDoc = await handle.payload.findByID({
      collection: 'users',
      id: juniorId,
      depth: 1,
      overrideAccess: true,
    })
    juniorActor = {
      ...(juniorDoc as Record<string, unknown>),
      authChannel: BA_ADMIN_SESSION_CHANNEL,
    }

    highInvitationId = await invite(highRoleId)
    lowInvitationId = await invite(lowRole)
  })

  it('service path (custom endpoint): denies revoking an invitation above the caller ceiling', async () => {
    await expect(
      revokeInvitationForRequest(
        { payload: handle.payload, user: juniorActor } as never,
        highInvitationId
      )
    ).rejects.toThrow()
    expect(await invitationStatus(highInvitationId)).toBe('pending')
  })

  it('REST DELETE path: denies deleting an invitation above the caller ceiling', async () => {
    await expect(
      handle.payload.delete({
        collection: 'invitations',
        id: highInvitationId,
        overrideAccess: false,
        user: juniorActor as never,
      })
    ).rejects.toThrow()
    expect(await invitationStatus(highInvitationId)).toBe('pending')
  })

  it('service path: allows revoking an invitation within the caller ceiling', async () => {
    await revokeInvitationForRequest(
      { payload: handle.payload, user: juniorActor } as never,
      lowInvitationId
    )
    expect(await invitationStatus(lowInvitationId)).not.toBe('pending')
  })

  it('rechecks the invitation ceiling after a concurrent resend changes its roles', async () => {
    const api = getAccessSuite(handle.payload)
    const pool = extractPool(handle.payload)
    const invitation = (await handle.payload.findByID({
      collection: 'invitations',
      id: lowInvitationId,
      depth: 0,
      overrideAccess: true,
    })) as { email: string }
    const blocker = await pool.connect()
    const lockKey = '912347891237'
    let resend: ReturnType<typeof api.invitations.issue> | undefined
    let revoke: ReturnType<typeof api.invitations.revoke> | undefined

    try {
      await pool.query(`
        CREATE OR REPLACE FUNCTION access_suite_test_block_invite_resend_role_update()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.status = 'expired' THEN
            PERFORM pg_advisory_xact_lock(${lockKey}::bigint);
          END IF;
          RETURN NEW;
        END
        $$`)
      await pool.query(`
        CREATE TRIGGER access_suite_test_block_invite_resend_role_update
        BEFORE UPDATE ON invitations
        FOR EACH ROW EXECUTE FUNCTION access_suite_test_block_invite_resend_role_update()`)
      await blocker.query('SELECT pg_advisory_lock($1::bigint)', [lockKey])

      resend = api.invitations.issue({
        email: invitation.email,
        roleIds: [highRoleId],

        reason: 'resend',
        sendEmail: false,
        invitationId: lowInvitationId,
      })
      expect(
        await waitForActivity(pool, (queries) =>
          queries.some(
            (query) =>
              query.toLowerCase().includes('update') && query.toLowerCase().includes('invitations')
          )
        )
      ).toBe(true)

      revoke = revokeInvitationForRequest(
        { payload: handle.payload, user: juniorActor } as never,
        lowInvitationId
      )
      expect(
        await waitForActivity(pool, (queries) =>
          queries.some((query) => query.toLowerCase().includes('pg_advisory_xact_lock'))
        )
      ).toBe(true)

      await blocker.query('SELECT pg_advisory_unlock($1::bigint)', [lockKey])
      await resend
      await expect(revoke).rejects.toThrow('invitation changed; retry')
      expect(await invitationStatus(lowInvitationId)).toBe('pending')
      await expect(
        revokeInvitationForRequest(
          { payload: handle.payload, user: juniorActor } as never,
          lowInvitationId
        )
      ).rejects.toThrow()
      expect(await invitationStatus(lowInvitationId)).toBe('pending')
    } finally {
      await blocker.query('SELECT pg_advisory_unlock($1::bigint)', [lockKey]).catch(() => {})
      await blocker.release()
      await Promise.allSettled([resend, revoke].filter(Boolean))
      await pool
        .query(
          'DROP TRIGGER IF EXISTS access_suite_test_block_invite_resend_role_update ON invitations'
        )
        .catch(() => {})
      await pool
        .query('DROP FUNCTION IF EXISTS access_suite_test_block_invite_resend_role_update()')
        .catch(() => {})
    }
  })

  it('denies a waiting native revoke after the caller loses deletion permission', async () => {
    const { payload } = handle
    const pool = extractPool(payload)
    const superAdmin = await bootstrapSuperAdmin(payload, {
      firstName: 'Super Admin',
      lastName: 'Tester',
      email: 'race-super-admin@example.test',
      password: 'Native-Test9!SuperAdmin',
    })
    const superAdminUser = await payload.findByID({
      collection: 'users',
      id: superAdmin.userId,
      depth: 1,
    })
    const invitation = await payload.findByID({ collection: 'invitations', id: lowInvitationId })
    const key = advisoryLockKey({
      kind: 'EMAIL_PROVISION_GUARD',
      email: invitation.email as string,
    })
    const blocker = await pool.connect()
    let pending: Promise<unknown> | undefined
    try {
      await blocker.query('SELECT pg_advisory_lock($1::bigint)', [key])
      pending = revokeInvitationForRequest({ payload, user: juniorActor } as never, lowInvitationId)
      void pending.catch(() => {})
      expect(
        await waitForActivity(pool, (queries) =>
          queries.some((query) => query.includes('pg_advisory_xact_lock'))
        )
      ).toBe(true)
      const [role] = juniorActor.roles as Array<{ id: string }>
      await payload.update({
        collection: 'roles',
        id: role!.id,
        data: {
          permissions: { collections: { invitations: { read: true } }, globals: {}, register: {} },
        },
        overrideAccess: false,
        user: { ...superAdminUser, authChannel: BA_ADMIN_SESSION_CHANNEL } as never,
      })
      await blocker.query('SELECT pg_advisory_unlock($1::bigint)', [key])
      await expect(pending).rejects.toThrow('Forbidden')
      expect(await invitationStatus(lowInvitationId)).toBe('pending')
    } finally {
      await blocker.query('SELECT pg_advisory_unlock($1::bigint)', [key])
      blocker.release()
      await pending?.catch(() => {})
    }
  })

  it('REST DELETE path: allows deleting an invitation within the caller ceiling', async () => {
    await handle.payload.delete({
      collection: 'invitations',
      id: lowInvitationId,
      overrideAccess: false,
      user: juniorActor as never,
    })
    expect(await invitationStatus(lowInvitationId)).toBeNull()
  })

  it('trusted server revoke needs no actor and consumes the pending state', async () => {
    await getAccessSuite(handle.payload).invitations.revoke({
      invitationId: highInvitationId,
    })
    expect(await invitationStatus(highInvitationId)).not.toBe('pending')
  })
})
