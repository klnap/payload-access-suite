import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { getAccessSuite } from '@klnap/payload-access-suite'
import {
  createEditorRole,
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { extractPool } from '../../../database/postgres/pg-host'

function parseInviteToken(inviteUrl: string): string {
  const token = new URL(inviteUrl).searchParams.get('token')
  if (!token) throw new Error('inviteUrl missing token')
  return token
}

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

describe.skipIf(!intDatabaseConfigured)('acceptInvite concurrency (postgres)', () => {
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

  it('only one concurrent accept succeeds for the same invitation token', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-${randomBytes(4).toString('hex')}@rbac-int.test`
    const password = 'Cc3!cccccccccc'

    const issued = await api.users.create({
      email,
      firstName: 'Invitee',
      lastName: 'Tester',
      roleIds: [roleId],
    })
    expect(issued.invitationId).toBeDefined()
    expect(issued.inviteUrl).toBeDefined()

    const invitationId = issued.invitationId!
    const token = parseInviteToken(issued.inviteUrl!)

    const [a, b] = await Promise.allSettled([
      api.invitations.accept({ invitationId, token, password }),
      api.invitations.accept({ invitationId, token, password }),
    ])

    let successCount = 0
    let userId = ''
    for (const result of [a, b]) {
      if (result.status !== 'fulfilled') continue
      const value = result.value as { status?: boolean; userId?: string; error?: string }
      if (value.status === true) {
        successCount += 1
        userId = value.userId ?? userId
      }
    }
    expect(successCount).toBe(1)
    expect(userId.length).toBeGreaterThan(0)

    const invitation = await handle.payload.findByID({
      collection: 'invitations',
      id: invitationId,
      depth: 0,
      overrideAccess: true,
    })
    expect((invitation as { status?: string }).status).toBe('accepted')

    const afterAccept = (await handle.payload.findByID({
      collection: 'users',
      id: userId,
      depth: 0,
      overrideAccess: true,
    })) as { provisioningStatus?: string; isActive?: boolean }
    expect(afterAccept.provisioningStatus).toBe('none')
    expect(afterAccept.isActive).toBe(true)

    const pool = extractPool(handle.payload)
    const accounts = await pool.query(
      `SELECT COUNT(*)::int AS count FROM pas_accounts WHERE user_id = $1 AND provider_id = 'credential'`,
      [userId]
    )
    const count = (accounts as { rows: Array<{ count: number }> }).rows[0]?.count ?? 0
    expect(count).toBe(1)
  })

  it('rejects old-token acceptance while resend has expired the invitation', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-resend-race-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = await api.users.create({
      email,
      firstName: 'Resend',
      lastName: 'race',
      roleIds: [roleId],
    })
    const invitationId = issued.invitationId!
    const oldToken = parseInviteToken(issued.inviteUrl!)
    const pool = extractPool(handle.payload)
    const blocker = await pool.connect()
    const lockKey = '912347891234'
    let resend: ReturnType<typeof api.invitations.issue> | undefined
    let accept: ReturnType<typeof api.invitations.accept> | undefined

    try {
      await pool.query(`
        CREATE OR REPLACE FUNCTION access_suite_test_block_invite_verification_delete()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          PERFORM pg_advisory_xact_lock(${lockKey}::bigint);
          RETURN OLD;
        END
        $$`)
      await pool.query(`
        CREATE TRIGGER access_suite_test_block_invite_verification_delete
        BEFORE DELETE ON pas_verifications
        FOR EACH ROW EXECUTE FUNCTION access_suite_test_block_invite_verification_delete()`)
      await blocker.query('SELECT pg_advisory_lock($1::bigint)', [lockKey])

      resend = api.invitations.issue({
        email,
        roleIds: [roleId],

        reason: 'resend',
        sendEmail: false,
        invitationId,
      })
      expect(
        await waitForActivity(pool, (queries) =>
          queries.some((query) => query.toLowerCase().includes('pas_verifications'))
        )
      ).toBe(true)

      const duringResend = await handle.payload.findByID({
        collection: 'invitations',
        id: invitationId,
        depth: 0,
        overrideAccess: true,
      })
      expect((duringResend as { status?: string }).status).toBe('expired')

      accept = api.invitations.accept({
        invitationId,
        token: oldToken,
        password: 'Cc3!cccccccccc',
      })
      const acceptedBeforeRotation = await accept
      expect(acceptedBeforeRotation).toEqual({ error: 'invalid_invite' })

      await blocker.query('SELECT pg_advisory_unlock($1::bigint)', [lockKey])
      const resent = await resend
      expect(resent.invitationId).toBe(invitationId)
      await expect(
        api.invitations.accept({
          invitationId,
          token: oldToken,
          password: 'Cc3!cccccccccc',
        })
      ).resolves.toEqual({ error: 'invalid_token' })

      const users = await handle.payload.find({
        collection: 'users',
        where: { email: { equals: email } },
        limit: 10,
        depth: 0,
        overrideAccess: true,
      })
      // Issuing and resending create no user row; the user is created only by acceptance.
      expect(users.docs).toHaveLength(0)

      const invitation = await handle.payload.findByID({
        collection: 'invitations',
        id: invitationId,
        depth: 0,
        overrideAccess: true,
      })
      expect((invitation as { status?: string }).status).toBe('pending')
      const verificationCount = await pool.query(
        'SELECT COUNT(*)::int AS count FROM pas_verifications WHERE invitation_id = $1',
        [invitationId]
      )
      expect(verificationCount.rows[0]?.count).toBe(1)

      const newToken = parseInviteToken(resent.inviteUrl!)
      expect(newToken).not.toBe(oldToken)
      const acceptedWithNewToken = await api.invitations.accept({
        invitationId,
        token: newToken,
        password: 'Cc3!cccccccccc',
      })
      expect(acceptedWithNewToken).toMatchObject({ status: true })
      const activeUser = (await handle.payload.findByID({
        collection: 'users',
        id: String((acceptedWithNewToken as { userId: string }).userId),
        depth: 1,
        overrideAccess: true,
      })) as { isActive?: boolean; provisioningStatus?: string; roles?: unknown[] }
      expect(activeUser.isActive).toBe(true)
      expect(activeUser.provisioningStatus).toBe('none')
      expect(
        (activeUser.roles ?? []).map((role) =>
          typeof role === 'string' ? role : String((role as { id?: string }).id)
        )
      ).toContain(String(roleId))
      const credentialCount = await pool.query(
        `SELECT COUNT(*)::int AS count FROM pas_accounts
         WHERE user_id = $1 AND provider_id = 'credential'`,
        [(acceptedWithNewToken as { userId: string }).userId]
      )
      expect(credentialCount.rows[0]?.count).toBe(1)
      const acceptedInvitation = await handle.payload.findByID({
        collection: 'invitations',
        id: invitationId,
        depth: 0,
        overrideAccess: true,
      })
      expect((acceptedInvitation as { status?: string }).status).toBe('accepted')
    } finally {
      await blocker.query('SELECT pg_advisory_unlock($1::bigint)', [lockKey]).catch(() => {})
      await blocker.release()
      await pool
        .query(
          'DROP TRIGGER IF EXISTS access_suite_test_block_invite_verification_delete ON pas_verifications'
        )
        .catch(() => {})
      await pool
        .query('DROP FUNCTION IF EXISTS access_suite_test_block_invite_verification_delete()')
        .catch(() => {})
      await Promise.allSettled([resend, accept].filter(Boolean))
    }
  })

  it('does not expire a resent invitation from a stale scheduler snapshot', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-expiry-resend-race-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = await api.users.create({
      email,
      firstName: 'Expiry',
      lastName: 'and resend',
      roleIds: [roleId],
    })
    const invitationId = issued.invitationId!
    const pool = extractPool(handle.payload)
    const blocker = await pool.connect()
    const lockKey = '912347891238'
    let resend: ReturnType<typeof api.invitations.issue> | undefined
    let expire: ReturnType<typeof api.invitations.expire> | undefined

    try {
      await pool.query(
        "UPDATE invitations SET expires_at = NOW() - INTERVAL '1 second' WHERE id = $1",
        [invitationId]
      )
      await pool.query(`
        CREATE OR REPLACE FUNCTION access_suite_test_block_invite_resend_for_expiry()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.status = 'expired' THEN
            PERFORM pg_advisory_xact_lock(${lockKey}::bigint);
          END IF;
          RETURN NEW;
        END
        $$`)
      await pool.query(`
        CREATE TRIGGER access_suite_test_block_invite_resend_for_expiry
        BEFORE UPDATE ON invitations
        FOR EACH ROW EXECUTE FUNCTION access_suite_test_block_invite_resend_for_expiry()`)
      await blocker.query('SELECT pg_advisory_lock($1::bigint)', [lockKey])

      resend = api.invitations.issue({
        email,
        roleIds: [roleId],

        reason: 'resend',
        sendEmail: false,
        invitationId,
      })
      expect(
        await waitForActivity(pool, (queries) =>
          queries.some(
            (query) =>
              query.toLowerCase().includes('update') && query.toLowerCase().includes('invitations')
          )
        )
      ).toBe(true)

      expire = api.invitations.expire({
        invitationId,
      })
      expect(
        await waitForActivity(pool, (queries) =>
          queries.some((query) => query.toLowerCase().includes('pg_advisory_xact_lock($1)'))
        )
      ).toBe(true)

      await blocker.query('SELECT pg_advisory_unlock($1::bigint)', [lockKey])
      const resent = await resend
      expect(await expire).toEqual({ ok: false })
      expect(resent.invitationId).toBe(invitationId)

      const invitation = await handle.payload.findByID({
        collection: 'invitations',
        id: invitationId,
        depth: 0,
        overrideAccess: true,
      })
      expect((invitation as { status?: string }).status).toBe('pending')
    } finally {
      await blocker.query('SELECT pg_advisory_unlock($1::bigint)', [lockKey]).catch(() => {})
      await blocker.release()
      await Promise.allSettled([resend, expire].filter(Boolean))
      await pool
        .query(
          'DROP TRIGGER IF EXISTS access_suite_test_block_invite_resend_for_expiry ON invitations'
        )
        .catch(() => {})
      await pool
        .query('DROP FUNCTION IF EXISTS access_suite_test_block_invite_resend_for_expiry()')
        .catch(() => {})
    }
  })

  it('keeps acceptance terminal while post-commit token cleanup is blocked against resend', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-cleanup-resend-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = await api.users.create({
      email,
      firstName: 'Cleanup',
      lastName: 'and resend',
      roleIds: [roleId],
    })
    const invitationId = issued.invitationId!
    const token = parseInviteToken(issued.inviteUrl!)
    const pool = extractPool(handle.payload)
    const blocker = await pool.connect()
    const lockKey = '912347891235'
    let accept: ReturnType<typeof api.invitations.accept> | undefined
    let resend: ReturnType<typeof api.invitations.issue> | undefined

    try {
      await pool.query(`
        CREATE OR REPLACE FUNCTION access_suite_test_block_invite_cleanup()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          PERFORM pg_advisory_xact_lock(${lockKey}::bigint);
          RETURN OLD;
        END
        $$`)
      await pool.query(`
        CREATE TRIGGER access_suite_test_block_invite_cleanup
        BEFORE DELETE ON pas_verifications
        FOR EACH ROW EXECUTE FUNCTION access_suite_test_block_invite_cleanup()`)
      await blocker.query('SELECT pg_advisory_lock($1::bigint)', [lockKey])

      accept = api.invitations.accept({
        invitationId,
        token,
        password: 'Cc3!cccccccccc',
      })
      expect(
        await waitForActivity(pool, (queries) =>
          queries.some((query) => query.toLowerCase().includes('pas_verifications'))
        )
      ).toBe(true)

      const committed = await handle.payload.findByID({
        collection: 'invitations',
        id: invitationId,
        depth: 0,
        overrideAccess: true,
      })
      expect((committed as { status?: string }).status).toBe('accepted')

      resend = api.invitations.issue({
        email,
        roleIds: [roleId],

        reason: 'resend',
        sendEmail: false,
        invitationId,
      })
      expect(
        await waitForActivity(pool, (queries) =>
          queries.some((query) => query.toLowerCase().includes('pg_advisory_xact_lock'))
        )
      ).toBe(true)

      await blocker.query('SELECT pg_advisory_unlock($1::bigint)', [lockKey])
      expect(await accept).toMatchObject({ status: true })
      await expect(resend).rejects.toThrow('no renewable invitation')

      const accepted = await handle.payload.findByID({
        collection: 'invitations',
        id: invitationId,
        depth: 0,
        overrideAccess: true,
      })
      expect((accepted as { status?: string }).status).toBe('accepted')
      const verificationCount = await pool.query(
        'SELECT COUNT(*)::int AS count FROM pas_verifications WHERE invitation_id = $1',
        [invitationId]
      )
      expect(verificationCount.rows[0]?.count).toBe(0)
    } finally {
      await blocker.query('SELECT pg_advisory_unlock($1::bigint)', [lockKey]).catch(() => {})
      await blocker.release()
      await Promise.allSettled([accept, resend].filter(Boolean))
      await pool
        .query('DROP TRIGGER IF EXISTS access_suite_test_block_invite_cleanup ON pas_verifications')
        .catch(() => {})
      await pool
        .query('DROP FUNCTION IF EXISTS access_suite_test_block_invite_cleanup()')
        .catch(() => {})
    }
  })

  it('keeps acceptance terminal when post-commit token cleanup fails', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-cleanup-failure-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = await api.users.create({
      email,
      firstName: 'Cleanup',
      lastName: 'failure',
      roleIds: [roleId],
    })
    const invitationId = issued.invitationId!
    const token = parseInviteToken(issued.inviteUrl!)
    const pool = extractPool(handle.payload)

    try {
      await pool.query(`
        CREATE OR REPLACE FUNCTION access_suite_test_fail_invite_cleanup()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          RAISE EXCEPTION 'access_suite_test_invite_cleanup_failure';
        END
        $$`)
      await pool.query(`
        CREATE TRIGGER access_suite_test_fail_invite_cleanup
        BEFORE DELETE ON pas_verifications
        FOR EACH ROW EXECUTE FUNCTION access_suite_test_fail_invite_cleanup()`)

      const accepted = await api.invitations.accept({
        invitationId,
        token,
        password: 'Cc3!cccccccccc',
      })
      expect(accepted).toMatchObject({ status: true })

      const invitation = await handle.payload.findByID({
        collection: 'invitations',
        id: invitationId,
        depth: 0,
        overrideAccess: true,
      })
      expect((invitation as { status?: string }).status).toBe('accepted')
      const retainedVerification = await pool.query(
        'SELECT COUNT(*)::int AS count FROM pas_verifications WHERE invitation_id = $1',
        [invitationId]
      )
      expect(retainedVerification.rows[0]?.count).toBe(1)
      await expect(
        api.invitations.accept({
          invitationId,
          token,
          password: 'Cc3!cccccccccc',
        })
      ).resolves.toEqual({ error: 'invalid_invite' })
      await expect(
        api.invitations.issue({
          email,
          roleIds: [roleId],

          reason: 'resend',
          sendEmail: false,
          invitationId,
        })
      ).rejects.toThrow('no renewable invitation')
    } finally {
      await pool
        .query('DROP TRIGGER IF EXISTS access_suite_test_fail_invite_cleanup ON pas_verifications')
        .catch(() => {})
      await pool
        .query('DROP FUNCTION IF EXISTS access_suite_test_fail_invite_cleanup()')
        .catch(() => {})
    }
  })

  it('does not let a concurrent revoke supersede a committed acceptance', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-accept-revoke-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = await api.users.create({
      email,
      firstName: 'Accept',
      lastName: 'and revoke',
      roleIds: [roleId],
    })
    const invitationId = issued.invitationId!
    const token = parseInviteToken(issued.inviteUrl!)
    const pool = extractPool(handle.payload)
    const blocker = await pool.connect()
    const lockKey = '912347891236'
    let accept: ReturnType<typeof api.invitations.accept> | undefined
    let revoke: ReturnType<typeof api.invitations.revoke> | undefined

    try {
      await pool.query(`
        CREATE OR REPLACE FUNCTION access_suite_test_block_invite_accept()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.status = 'accepted' THEN
            PERFORM pg_advisory_xact_lock(${lockKey}::bigint);
          END IF;
          RETURN NEW;
        END
        $$`)
      await pool.query(`
        CREATE TRIGGER access_suite_test_block_invite_accept
        BEFORE UPDATE ON invitations
        FOR EACH ROW EXECUTE FUNCTION access_suite_test_block_invite_accept()`)
      await blocker.query('SELECT pg_advisory_lock($1::bigint)', [lockKey])

      accept = api.invitations.accept({
        invitationId,
        token,
        password: 'Cc3!cccccccccc',
      })
      expect(
        await waitForActivity(pool, (queries) =>
          queries.some(
            (query) =>
              query.toLowerCase().includes('update') && query.toLowerCase().includes('invitations')
          )
        )
      ).toBe(true)

      revoke = api.invitations.revoke({
        invitationId,
      })
      expect(
        await waitForActivity(pool, (queries) =>
          queries.some((query) => query.toLowerCase().includes('pg_advisory_xact_lock'))
        )
      ).toBe(true)

      await blocker.query('SELECT pg_advisory_unlock($1::bigint)', [lockKey])
      expect(await accept).toMatchObject({ status: true })
      await expect(revoke).rejects.toThrow('not pending')

      const invitation = await handle.payload.findByID({
        collection: 'invitations',
        id: invitationId,
        depth: 0,
        overrideAccess: true,
      })
      expect((invitation as { status?: string }).status).toBe('accepted')
      await expect(
        api.invitations.accept({
          invitationId,
          token,
          password: 'Cc3!cccccccccc',
        })
      ).resolves.toEqual({ error: 'invalid_invite' })
    } finally {
      await blocker.query('SELECT pg_advisory_unlock($1::bigint)', [lockKey]).catch(() => {})
      await blocker.release()
      await Promise.allSettled([accept, revoke].filter(Boolean))
      await pool
        .query('DROP TRIGGER IF EXISTS access_suite_test_block_invite_accept ON invitations')
        .catch(() => {})
      await pool
        .query('DROP FUNCTION IF EXISTS access_suite_test_block_invite_accept()')
        .catch(() => {})
    }
  })

  it('preserves the invite token when the Payload acceptance commit fails', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-rollback-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = await api.users.create({
      email,
      firstName: 'Rollback',
      lastName: 'test',
      roleIds: [roleId],
    })
    const invitationId = issued.invitationId!
    const token = parseInviteToken(issued.inviteUrl!)
    const pool = extractPool(handle.payload)

    try {
      await pool.query(`
        CREATE OR REPLACE FUNCTION access_suite_test_fail_invite_accept()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.status = 'accepted' THEN
            RAISE EXCEPTION 'access_suite_test_invite_accept_failure';
          END IF;
          RETURN NEW;
        END
        $$`)
      await pool.query(`
        CREATE CONSTRAINT TRIGGER access_suite_test_fail_invite_accept
        AFTER UPDATE ON invitations
        DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION access_suite_test_fail_invite_accept()`)

      await expect(
        api.invitations.accept({ invitationId, token, password: 'Cc3!cccccccccc' })
      ).resolves.toEqual({ error: 'provisioning_failed' })

      const afterRollback = await handle.payload.findByID({
        collection: 'invitations',
        id: invitationId,
        depth: 0,
        overrideAccess: true,
      })
      expect((afterRollback as { status?: string }).status).toBe('pending')
      // The anchor created by the failed attempt must not survive as an orphaned account.
      const orphan = await handle.payload.find({
        collection: 'users',
        where: { email: { equals: email } },
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })
      expect(orphan.docs).toHaveLength(0)

      await pool.query('DROP TRIGGER IF EXISTS access_suite_test_fail_invite_accept ON invitations')
      const retried = await api.invitations.accept({
        invitationId,
        token,
        password: 'Cc3!cccccccccc',
      })
      expect(retried).toMatchObject({ status: true })
    } finally {
      await pool
        .query('DROP TRIGGER IF EXISTS access_suite_test_fail_invite_accept ON invitations')
        .catch(() => {})
      await pool
        .query('DROP FUNCTION IF EXISTS access_suite_test_fail_invite_accept()')
        .catch(() => {})
    }
  })
})
