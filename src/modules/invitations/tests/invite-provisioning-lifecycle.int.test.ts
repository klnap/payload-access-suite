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
import { API_PATH } from '../../../shared/paths/api-paths'
import { ACCESS_SUITE_AUTH_ROUTES } from '../../../shared/paths/auth-routes'

function parseInviteToken(inviteUrl: string): string {
  const url = new URL(inviteUrl)
  const token = url.searchParams.get('token')
  if (url.hash || url.searchParams.size !== 1 || !token) {
    throw new Error('inviteUrl must contain only a token query parameter')
  }
  return token
}

describe.skipIf(!intDatabaseConfigured)('native auth invitation provisioning (postgres)', () => {
  let nativeHandle: RbacIntHandle

  beforeAll(async () => {
    nativeHandle = await createRbacIntPayload({ nativeUsersAuth: true })
  })

  afterAll(async () => {
    await nativeHandle?.destroy()
  })

  it('accepts and persists an invitation for a native Payload auth collection', async () => {
    const { cacheKey, payload } = nativeHandle
    const api = getAccessSuite(payload)
    const roleId = await createEditorRole(nativeHandle.payload)
    const email = `invite-native-auth-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = await api.users.create({
      email,
      firstName: 'Native',
      lastName: 'auth invitee',
      roleIds: [roleId],
    })

    const response = await handleEndpoints({
      config: payload.config,
      payloadInstanceCacheKey: cacheKey,
      request: new Request(
        `http://rbac-int.test/api/access-suite/auth${ACCESS_SUITE_AUTH_ROUTES.invitations.accept}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            invitationId: issued.invitationId,
            token: parseInviteToken(issued.inviteUrl!),
            password: 'Cc3!cccccccccc',
          }),
        }
      ),
    })
    expect(response.status).toBe(200)
    const accepted = (await response.json()) as { status?: boolean; userId?: string }
    expect(accepted.status).toBe(true)
    expect(typeof accepted.userId).toBe('string')
    expect(accepted.userId).not.toBe(issued.invitationId)
    const user = (await nativeHandle.payload.findByID({
      collection: 'users',
      id: accepted.userId!,
      depth: 0,
      overrideAccess: true,
    })) as { isActive?: boolean; provisioningStatus?: string }
    expect(user.isActive).toBe(true)
    expect(user.provisioningStatus).toBe('none')
    const persisted = await extractPool(nativeHandle.payload).query(
      'SELECT id, is_active, provisioning_status FROM users WHERE id = $1',
      [accepted.userId]
    )
    expect(persisted.rows).toHaveLength(1)
    expect(persisted.rows[0]).toMatchObject({
      id: accepted.userId!,
      is_active: true,
      provisioning_status: 'none',
    })
  })
})

describe.skipIf(!intDatabaseConfigured)('invite provisioning lifecycle (postgres)', () => {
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

  it('keeps an invitation pending and reports no delivery with the native console fallback', async () => {
    const roleId = await createEditorRole(handle.payload)
    const originalEmailConfig = handle.payload.config.email
    const originalAdapter = handle.payload.email
    const email = 'console-delivery@rbac-int.test'
    try {
      handle.payload.config.email = undefined
      handle.payload.email = { ...originalAdapter, name: 'console' }
      const issued = await getAccessSuite(handle.payload).invitations.issue({
        email,
        firstName: 'Invited',
        lastName: 'Person',
        roleIds: [roleId],
        reason: 'create',
      })
      expect(issued.emailSent).toBe(false)
      const invitation = await handle.payload.findByID({
        collection: 'invitations',
        id: issued.invitationId,
        depth: 0,
        overrideAccess: true,
      })
      expect(invitation).toMatchObject({ email, status: 'pending' })
    } finally {
      handle.payload.email = originalAdapter
      handle.payload.config.email = originalEmailConfig
    }
  })

  it('does not create a user when issuing an invite', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-prov-${randomBytes(4).toString('hex')}@rbac-int.test`
    const password = 'Cc3!cccccccccc'

    const issued = await api.users.create({
      email,
      firstName: 'Invitee',
      lastName: 'Tester',
      roleIds: [roleId],
    })
    expect(issued.inviteUrl).toBeDefined()
    expect(issued.invitationId).toBeDefined()
    expect('id' in issued).toBe(false)
    const issuedInvitation = await handle.payload.findByID({
      collection: 'invitations',
      id: issued.invitationId!,
      depth: 0,
      overrideAccess: true,
    })
    const ttlRemaining =
      new Date((issuedInvitation as { expiresAt: string }).expiresAt).getTime() - Date.now()
    expect(ttlRemaining).toBeGreaterThan(86_340_000)
    expect(ttlRemaining).toBeLessThanOrEqual(86_400_000)

    const beforeUsers = await handle.payload.find({
      collection: 'users',
      where: { email: { equals: email } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    expect(beforeUsers.docs).toHaveLength(0)
    expect((issuedInvitation as { userId?: string | null }).userId ?? null).toBeNull()

    const invitationId = issued.invitationId!
    const token = parseInviteToken(issued.inviteUrl!)
    const validationResponse = await handleEndpoints({
      config: handle.payload.config,
      payloadInstanceCacheKey: handle.cacheKey,
      request: new Request(`http://rbac-int.test/api${API_PATH.invitations.validate}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
      }),
    })
    expect(validationResponse.status).toBe(200)
    expect(validationResponse.headers.get('cache-control')).toBe('no-store')
    const validation = await validationResponse.json()
    expect(validation).toEqual({ invitationId, email })
    expect(JSON.stringify(validation)).not.toContain(token)

    const invalidResponse = await handleEndpoints({
      config: handle.payload.config,
      payloadInstanceCacheKey: handle.cacheKey,
      request: new Request(`http://rbac-int.test/api${API_PATH.invitations.validate}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: 'invalid-token' }),
      }),
    })
    expect(invalidResponse.status).toBe(400)
    expect(invalidResponse.headers.get('cache-control')).toBe('no-store')
    expect(await invalidResponse.json()).toEqual({ error: 'Invalid invitation' })

    const unavailableAcceptResponse = await handleEndpoints({
      config: handle.payload.config,
      payloadInstanceCacheKey: handle.cacheKey,
      request: new Request(
        `http://rbac-int.test/api/access-suite/auth${ACCESS_SUITE_AUTH_ROUTES.invitations.accept}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ invitationId, token: 'invalid-token' }),
        }
      ),
    })
    expect(unavailableAcceptResponse.status).toBe(400)
    expect(await unavailableAcceptResponse.json()).toEqual({
      error: 'Invitation unavailable',
      code: 'INVITATION_UNAVAILABLE',
    })

    const accepted = (await api.invitations.accept({ invitationId, token, password })) as {
      status?: boolean
      userId?: string
    }
    expect(accepted).toMatchObject({ status: true })
    expect(accepted.userId).toBeDefined()

    const after = (await handle.payload.findByID({
      collection: 'users',
      id: accepted.userId!,
      depth: 0,
      overrideAccess: true,
    })) as { provisioningStatus?: string; isActive?: boolean }
    expect(after.provisioningStatus).toBe('none')
    expect(after.isActive).toBe(true)

    const invitation = await handle.payload.findByID({
      collection: 'invitations',
      id: invitationId,
      depth: 0,
      overrideAccess: true,
    })
    expect((invitation as { status?: string }).status).toBe('accepted')
    const remainingVerification = await extractPool(handle.payload).query(
      'SELECT COUNT(*)::int AS count FROM pas_verifications WHERE invitation_id = $1',
      [invitationId]
    )
    expect(remainingVerification.rows[0]?.count).toBe(0)
  })

  it('reconciles an accepted invite when PostgreSQL loses the commit acknowledgement', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-commit-ack-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = await api.users.create({
      email,
      firstName: 'Commit',
      lastName: 'acknowledgement recovery',
      roleIds: [roleId],
    })

    const db = handle.payload.db as unknown as {
      commitTransaction: (transactionID: string | number) => Promise<void>
    }
    const commit = db.commitTransaction.bind(handle.payload.db)
    const invitationCollection = handle.payload.collections.invitations!.config
    let acceptanceTransactionId: string | number | undefined
    const captureAcceptanceTransaction = ({
      data,
      req,
    }: {
      data?: Record<string, unknown>
      req: { transactionID?: string | number | null }
    }) => {
      if (data?.status === 'accepted' && req.transactionID != null) {
        acceptanceTransactionId = req.transactionID
      }
      return data
    }
    invitationCollection.hooks!.beforeChange!.push(captureAcceptanceTransaction as never)
    let injected = false
    db.commitTransaction = async (transactionID) => {
      await commit(transactionID)
      if (
        !injected &&
        acceptanceTransactionId != null &&
        String(transactionID) === String(acceptanceTransactionId)
      ) {
        injected = true
        throw new Error('test-only lost commit acknowledgement')
      }
    }

    let accepted: unknown
    try {
      accepted = await api.invitations.accept({
        invitationId: issued.invitationId,
        token: parseInviteToken(issued.inviteUrl!),
        password: 'Cc3!cccccccccc',
      })
    } finally {
      db.commitTransaction = commit
      invitationCollection.hooks!.beforeChange = invitationCollection.hooks!.beforeChange!.filter(
        (hook) => hook !== (captureAcceptanceTransaction as never)
      )
    }

    expect(injected).toBe(true)
    expect(acceptanceTransactionId).toBeDefined()
    const { status, userId } = accepted as { status: boolean; userId: string }
    expect(status).toBe(true)
    expect(typeof userId).toBe('string')
    const invitation = await handle.payload.findByID({
      collection: 'invitations',
      id: issued.invitationId,
      depth: 0,
      overrideAccess: true,
    })
    expect((invitation as { status?: string }).status).toBe('accepted')
    const user = (await handle.payload.findByID({
      collection: 'users',
      id: userId,
      depth: 0,
      overrideAccess: true,
    })) as { isActive?: boolean; provisioningStatus?: string }
    expect(user.isActive).toBe(true)
    expect(user.provisioningStatus).toBe('none')
    const credential = await extractPool(handle.payload).query(
      "SELECT COUNT(*)::int AS count FROM pas_accounts WHERE user_id = $1 AND provider_id = 'credential'",
      [userId]
    )
    expect(credential.rows[0]?.count).toBe(1)
  })

  it('does not commit invitation acceptance when the user update result is not persisted', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-unpersisted-user-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = await api.users.create({
      email,
      firstName: 'Unpersisted',
      lastName: 'user result',
      roleIds: [roleId],
    })

    const mutablePayload = handle.payload as unknown as {
      update: (args: unknown) => Promise<unknown>
    }
    const update = mutablePayload.update.bind(handle.payload)
    let simulatedMissingUserWrite = false
    mutablePayload.update = async (args) => {
      const updateArgs = args as {
        collection?: string
        context?: Record<string, unknown>
        id?: string | number
      }
      if (
        updateArgs.collection === 'users' &&
        updateArgs.context?.pasOp === 'INVITATION_ACCEPT_PROVISION'
      ) {
        simulatedMissingUserWrite = true
        return {
          id: updateArgs.id,
          isActive: true,
          provisioningStatus: 'none',
        }
      }
      return update(args)
    }

    let result: unknown
    try {
      result = await api.invitations.accept({
        invitationId: issued.invitationId,
        token: parseInviteToken(issued.inviteUrl!),
        password: 'Cc3!cccccccccc',
      })
    } finally {
      mutablePayload.update = update
    }

    expect(simulatedMissingUserWrite).toBe(true)
    expect(result).toMatchObject({ error: 'provisioning_failed' })
    const invitation = await handle.payload.findByID({
      collection: 'invitations',
      id: issued.invitationId,
      depth: 0,
      overrideAccess: true,
    })
    const { status, userId } = invitation as { status: string; userId: string }
    expect(status).toBe('pending')
    expect(userId).toBeTruthy()
    const user = await handle.payload
      .findByID({
        collection: 'users',
        id: userId,
        depth: 0,
        overrideAccess: true,
      })
      .catch(() => null)
    expect(user).toBeNull()
    const credentials = await extractPool(handle.payload).query(
      "SELECT COUNT(*)::int AS count FROM pas_accounts WHERE user_id = $1 AND provider_id = 'credential'",
      [userId]
    )
    expect(credentials.rows[0]?.count).toBe(0)
  })

  it('accepts an invitation through the Better Auth HTTP endpoint', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-http-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = await api.users.create({
      email,
      firstName: 'HTTP',
      lastName: 'invitation acceptance',
      roleIds: [roleId],
    })

    const response = await handleEndpoints({
      config: handle.payload.config,
      payloadInstanceCacheKey: handle.cacheKey,
      request: new Request(
        `http://rbac-int.test/api/access-suite/auth${ACCESS_SUITE_AUTH_ROUTES.invitations.accept}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            invitationId: issued.invitationId,
            token: parseInviteToken(issued.inviteUrl!),
            password: 'Cc3!cccccccccc',
          }),
        }
      ),
    })

    expect(response.status).toBe(200)
    const accepted = await response.json()
    expect(accepted.status).toBe(true)
    const userId = accepted.userId
    expect(typeof userId).toBe('string')
    const invitation = await handle.payload.findByID({
      collection: 'invitations',
      id: issued.invitationId,
      depth: 0,
      overrideAccess: true,
    })
    expect((invitation as { status?: string }).status).toBe('accepted')
    const user = (await handle.payload.findByID({
      collection: 'users',
      id: userId,
      depth: 0,
      overrideAccess: true,
    })) as { isActive?: boolean; provisioningStatus?: string }
    expect(user.isActive).toBe(true)
    expect(user.provisioningStatus).toBe('none')
    const credential = await extractPool(handle.payload).query(
      "SELECT COUNT(*)::int AS count FROM pas_accounts WHERE user_id = $1 AND provider_id = 'credential'",
      [userId]
    )
    expect(credential.rows[0]?.count).toBe(1)
  })

  it('resend pending invite does not create a user', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-resend-${randomBytes(4).toString('hex')}@rbac-int.test`

    const issued = await api.users.create({
      email,
      firstName: 'Resend',
      lastName: 'Me',
      roleIds: [roleId],
    })
    const { invitationId } = issued

    const resent = await api.invitations.issue({
      email,
      roleIds: [roleId],

      reason: 'resend',
      sendEmail: false,
      invitationId,
    })
    expect(resent.invitationId).toBe(invitationId)
    expect(new URL(resent.inviteUrl).search).toMatch(/^\?token=/)
    expect(resent.inviteUrl).not.toBe(issued.inviteUrl)
    const staleAccept = await api.invitations.accept({
      invitationId,
      token: parseInviteToken(issued.inviteUrl),
      password: 'Cc3!cccccccccc',
    })
    expect(staleAccept).toEqual({ error: 'invalid_token' })
  })

  it('does not change the invitation email during resend', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-email-stable-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = await api.users.create({
      email,
      firstName: 'Stable',
      lastName: 'email',
      roleIds: [roleId],
    })

    await expect(
      api.invitations.issue({
        email: `other-${email}`,
        roleIds: [roleId],

        reason: 'resend',
        sendEmail: false,
        invitationId: issued.invitationId,
      })
    ).rejects.toThrow('invitation email cannot change during resend')

    const invitation = await handle.payload.findByID({
      collection: 'invitations',
      id: issued.invitationId,
      depth: 0,
      overrideAccess: true,
    })
    expect((invitation as { email?: string; status?: string }).email).toBe(email)
    expect((invitation as { status?: string }).status).toBe('pending')
    await expect(
      api.invitations.accept({
        invitationId: issued.invitationId,
        token: parseInviteToken(issued.inviteUrl),
        password: 'Cc3!cccccccccc',
      })
    ).resolves.toMatchObject({ status: true })
  })

  it('uses a custom invitation lifetime and resets expiry when rotating the token', async () => {
    const configured = await createRbacIntPayload({ invitations: { expiresIn: 120 } })
    try {
      const api = getAccessSuite(configured.payload)
      const roleId = await createEditorRole(configured.payload)
      const email = `invite-custom-ttl-${randomBytes(4).toString('hex')}@rbac-int.test`
      const issued = await api.users.create({
        email,
        firstName: 'Custom',
        lastName: 'TTL',
        roleIds: [roleId],
      })
      const {
        rows: [initial],
      } = await extractPool(configured.payload).query(
        'SELECT expires_at FROM invitations WHERE id = $1',
        [issued.invitationId]
      )
      const initialRemaining = new Date(initial.expires_at).getTime() - Date.now()
      expect(initialRemaining).toBeGreaterThan(110_000)
      expect(initialRemaining).toBeLessThanOrEqual(120_000)

      await extractPool(configured.payload).query(
        "UPDATE invitations SET expires_at = NOW() - INTERVAL '1 second' WHERE id = $1",
        [issued.invitationId]
      )
      const resent = await api.invitations.issue({
        email,
        roleIds: [roleId],

        reason: 'resend',
        sendEmail: false,
        invitationId: issued.invitationId,
      })
      const {
        rows: [renewed],
      } = await extractPool(configured.payload).query(
        'SELECT expires_at FROM invitations WHERE id = $1',
        [issued.invitationId]
      )
      const renewedRemaining = new Date(renewed.expires_at).getTime() - Date.now()

      expect(resent.invitationId).toBe(issued.invitationId)
      expect(resent.inviteUrl).not.toBe(issued.inviteUrl)
      expect(renewedRemaining).toBeGreaterThan(110_000)
      expect(renewedRemaining).toBeLessThanOrEqual(120_000)
      expect(
        await api.invitations.accept({
          invitationId: issued.invitationId!,
          token: parseInviteToken(issued.inviteUrl!),
          password: 'Cc3!cccccccccc',
        })
      ).toEqual({ error: 'invalid_token' })
    } finally {
      await configured.destroy()
    }
  })

  it('revoke pending invite leaves no user', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-revoke-${randomBytes(4).toString('hex')}@rbac-int.test`

    const issued = await api.users.create({
      email,
      firstName: 'Revoke',
      lastName: 'Me',
      roleIds: [roleId],
    })
    const { invitationId } = issued

    await api.invitations.revoke({
      invitationId,
    })

    const invitation = await handle.payload.findByID({
      collection: 'invitations',
      id: invitationId,
      depth: 0,
      overrideAccess: true,
    })
    expect((invitation as { status?: string }).status).toBe('superseded')

    const found = await handle.payload.find({
      collection: 'users',
      where: { email: { equals: email } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    expect(found.docs).toHaveLength(0)

    const revokedTokenAccept = await api.invitations.accept({
      invitationId,
      token: parseInviteToken(issued.inviteUrl!),
      password: 'Cc3!cccccccccc',
    })
    expect(revokedTokenAccept).toEqual({ error: 'invalid_invite' })
    const accounts = await extractPool(handle.payload).query(
      'SELECT COUNT(*)::int AS count FROM pas_accounts WHERE user_id = $1',
      [String(invitationId)]
    )
    expect(accounts.rows[0]?.count).toBe(0)
  })

  it('expired invite token cannot provision a user', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-expire-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = await api.users.create({
      email,
      firstName: 'Expire',
      lastName: 'Me',
      roleIds: [roleId],
    })
    const token = parseInviteToken(issued.inviteUrl!)
    const pool = extractPool(handle.payload)
    await pool.query(
      "UPDATE invitations SET expires_at = NOW() - INTERVAL '1 second' WHERE id = $1",
      [issued.invitationId]
    )
    await api.invitations.expire({
      invitationId: issued.invitationId!,
    })

    const expiredTokenAccept = await api.invitations.accept({
      invitationId: issued.invitationId!,
      token,
      password: 'Cc3!cccccccccc',
    })
    expect(expiredTokenAccept).toEqual({ error: 'invalid_invite' })
    const invitation = await handle.payload.findByID({
      collection: 'invitations',
      id: issued.invitationId!,
      depth: 0,
      overrideAccess: true,
    })
    expect((invitation as { status?: string }).status).toBe('expired')
    const users = await handle.payload.find({
      collection: 'users',
      where: { email: { equals: email } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    expect(users.docs).toHaveLength(0)
    const verifications = await pool.query(
      'SELECT COUNT(*)::int AS count FROM pas_verifications WHERE invitation_id = $1',
      [issued.invitationId]
    )
    expect(verifications.rows[0]?.count).toBe(1)
  })

  it('resend of an expired invite creates no user until acceptance', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-expired-resend-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = await api.users.create({
      email,
      firstName: 'Expired',
      lastName: 'resend',
      roleIds: [roleId],
    })
    await extractPool(handle.payload).query(
      "UPDATE invitations SET expires_at = NOW() - INTERVAL '1 second' WHERE id = $1",
      [issued.invitationId]
    )
    await api.invitations.expire({
      invitationId: issued.invitationId,
    })

    const resent = await api.invitations.issue({
      email,
      roleIds: [roleId],

      reason: 'resend',
      sendEmail: false,
      invitationId: issued.invitationId,
    })
    expect(resent.invitationId).toBe(issued.invitationId)
    const renewed = await handle.payload.findByID({
      collection: 'invitations',
      id: issued.invitationId,
      depth: 0,
      overrideAccess: true,
    })
    expect((renewed as { userId?: string | null }).userId ?? null).toBeNull()
    const beforeAccept = await handle.payload.find({
      collection: 'users',
      where: { email: { equals: email } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    expect(beforeAccept.docs).toHaveLength(0)

    const result = await api.invitations.accept({
      invitationId: issued.invitationId,
      token: parseInviteToken(resent.inviteUrl),
      password: 'Cc3!cccccccccc',
    })
    if (!('status' in result)) throw new Error(result.error)
    const created = (await handle.payload.findByID({
      collection: 'users',
      id: result.userId,
      depth: 0,
      overrideAccess: true,
    })) as { provisioningStatus?: string; isActive?: boolean }
    expect(created.provisioningStatus).toBe('none')
    expect(created.isActive).toBe(true)
  })

  it('does not expire a still-live invitation when the expiry API is called early', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-expire-early-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = await api.users.create({
      email,
      firstName: 'Not',
      lastName: 'expired',
      roleIds: [roleId],
    })

    await expect(
      api.invitations.expire({
        invitationId: issued.invitationId,
      })
    ).resolves.toEqual({ ok: false })
    const invitation = await handle.payload.findByID({
      collection: 'invitations',
      id: issued.invitationId,
      depth: 0,
      overrideAccess: true,
    })
    expect((invitation as { status?: string }).status).toBe('pending')
    await expect(
      api.invitations.accept({
        invitationId: issued.invitationId,
        token: parseInviteToken(issued.inviteUrl),
        password: 'Cc3!cccccccccc',
      })
    ).resolves.toMatchObject({ status: true })
  })

  it('rejects an expired invitation before the cleanup job runs', async () => {
    const api = getAccessSuite(handle.payload)
    const roleId = await createEditorRole(handle.payload)
    const email = `invite-no-cleanup-${randomBytes(4).toString('hex')}@rbac-int.test`
    const issued = await api.users.create({
      email,
      firstName: 'No',
      lastName: 'Cleanup',
      roleIds: [roleId],
    })
    const token = parseInviteToken(issued.inviteUrl!)
    await extractPool(handle.payload).query(
      'UPDATE invitations SET expires_at = NOW() WHERE id = $1',
      [issued.invitationId]
    )

    const result = await api.invitations.accept({
      invitationId: issued.invitationId!,
      token,
      password: 'Cc3!cccccccccc',
    })
    const invitation = await handle.payload.findByID({
      collection: 'invitations',
      id: issued.invitationId!,
      depth: 0,
      overrideAccess: true,
    })

    expect(result).toEqual({ error: 'invalid_invite' })
    expect((invitation as { status?: string }).status).toBe('pending')
  })
})
