import { describe, expect, it } from 'bun:test'
import { getAccessSuite } from '@klnap/payload-access-suite'
import { bootstrapSuperAdmin } from '../../../src/modules/bootstrap/services/bootstrap-super-admin'
import { getAccessSuiteHandler } from '../../../src/payload/context/access-suite-surface'
import { createRbacIntPayload, intDatabaseConfigured } from '../../helpers/rbac-int-payload'

const origin = 'http://rbac-int.test'
const password = 'Native-test-9x!Password'

describe.skipIf(!intDatabaseConfigured)('native record identifiers (postgres)', () => {
  it('uses the default serial adapter for Super Admin, native relationships, invitations and sessions', async () => {
    const audit: Array<Record<string, unknown>> = []
    const { payload, destroy } = await createRbacIntPayload({
      serial: true,
      nativeUsersAuth: true,
      onAudit: (event) => audit.push(event),
    })
    try {
      expect(payload.db.defaultIDType).toBe('number')
      expect(payload.db.allowIDOnCreate).toBe(false)
      const superAdmin = await bootstrapSuperAdmin(payload, {
        firstName: 'Super Admin',
        lastName: 'Tester',
        email: 'native-superAdmin@example.test',
        password,
      })
      const superAdminRecord = await payload.findByID({
        collection: 'users',
        id: superAdmin.userId,
        depth: 0,
      })
      expect(typeof superAdminRecord.id).toBe('number')

      const role = await payload.create({
        collection: 'roles',
        data: {
          name: 'Native Editor',
          permissions: { collections: {}, globals: {}, register: {} },
        },
      })
      expect(typeof role.id).toBe('number')
      const api = getAccessSuite(payload)
      const direct = {
        email: 'native-direct@example.test',
        firstName: 'Native',
        lastName: 'Direct',
        roleIds: [role.id],
        skipInvite: true as const,
      }
      await expect(api.users.create({ ...direct, id: 100 })).rejects.toThrow('use idempotencyKey')
      const [first, second] = await Promise.all([
        api.users.create({ ...direct, idempotencyKey: 'native-create' }),
        api.users.create({ ...direct, idempotencyKey: 'native-create' }),
      ])
      expect(first).toEqual(second)
      if (!('id' in first)) throw new Error('Expected a provisioned account')
      expect(typeof first.id).toBe('number')
      const record = await payload.findByID({ collection: 'users', id: first.id, depth: 0 })
      expect(record.roles).toEqual([role.id])
      await expect(api.passwords.sendSet({ userId: first.id })).resolves.toEqual({ ok: true })
      expect(audit.at(-1)).toMatchObject({
        type: 'set_password_requested',
        actor: null,
        channel: 'server',
      })
      await api.users.delete({ userId: first.id })

      const issued = await api.invitations.issue({
        email: 'native-invited@example.test',
        firstName: 'Native',
        lastName: 'Invitee',
        roleIds: [role.id],
        reason: 'create',
        sendEmail: false,
      })
      expect(typeof issued.invitationId).toBe('number')
      expect(issued.invitationId).toBe(superAdminRecord.id)
      const token = new URL(issued.inviteUrl).searchParams.get('token')!
      const accepted = await api.invitations.accept({
        invitationId: issued.invitationId,
        token,
        password,
      })
      if (!('status' in accepted)) throw new Error(`Invitation failed: ${accepted.error}`)
      expect(typeof accepted.userId).toBe('number')
      expect(accepted.userId).not.toBe(superAdminRecord.id)

      const login = await getAccessSuiteHandler(payload)(
        new Request(`${origin}/api/access-suite/auth/sign-in/email`, {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'native-invited@example.test', password }),
        })
      )
      expect(login.status).toBe(200)
      await expect(api.passwords.sendReset({ userId: accepted.userId })).resolves.toEqual({
        ok: true,
      })
      expect(audit.at(-1)).toMatchObject({
        type: 'password_reset_requested',
        actor: null,
        channel: 'server',
      })
      const sessions = await api.sessions.list({
        targetUserId: accepted.userId,
        headers: new Headers(),
      })
      expect(sessions).toHaveLength(1)
      await api.sessions.revokeAll({ targetUserId: accepted.userId })
      expect(
        await api.sessions.list({ targetUserId: accepted.userId, headers: new Headers() })
      ).toEqual([])

      await api.users.delete({ userId: accepted.userId })
    } finally {
      await destroy()
    }
  })

  it('uses custom host IDs with either native field defaults or explicit caller IDs', async () => {
    const { payload, destroy } = await createRbacIntPayload({ serial: true, customUserIds: true })
    try {
      const superAdmin = await bootstrapSuperAdmin(payload, {
        firstName: 'Super Admin',
        lastName: 'Tester',
        email: 'custom-superAdmin@example.test',
        password,
      })
      expect(superAdmin.userId).toStartWith('host-')
      const role = await payload.create({
        collection: 'roles',
        data: {
          name: 'Custom Editor',
          permissions: { collections: {}, globals: {}, register: {} },
        },
      })
      const input = {
        email: 'custom-editor@example.test',
        firstName: 'Custom',
        lastName: 'Editor',
        roleIds: [role.id],
        skipInvite: true as const,
        id: 'existing-host-id',
      }
      const api = getAccessSuite(payload)
      expect(await api.users.create(input)).toMatchObject({ id: input.id })
      expect(await api.users.create(input)).toMatchObject({ id: input.id })
      await api.passwords.set({ userId: input.id, password })
      expect(await api.users.hasPasswordLogin({ userId: input.id })).toBe(true)
    } finally {
      await destroy()
    }
  })
})
