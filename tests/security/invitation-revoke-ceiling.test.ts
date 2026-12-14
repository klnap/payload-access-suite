import { describe, expect, mock, test } from 'bun:test'
import type { Payload } from 'payload'
import { createInvitationsCollection } from '../../src/modules/invitations/collections/invitations.collection'
import { setRegisteredHost } from '../../src/payload/context/host-registry'
import { API_PATH } from '../../src/shared/paths/api-paths'
import { jsonRequestBody } from '../helpers/json-request-body'
import { registerTestAccessSuite } from '../helpers/register-test-access-suite'

const { createInvitationEndpoints } = await import(
  '../../src/modules/invitations/endpoints/invitations'
)

const revoke = createInvitationEndpoints().find(
  (e) => e.path === API_PATH.invitations.revoke && e.method === 'post'
)?.handler

if (!revoke) throw new Error('missing invitations revoke handler')

const juniorRole = {
  name: 'Junior',
  permissions: { collections: { invitations: { read: true, delete: true } } },
}
const junior = {
  id: 'jr-1',
  type: 'human',
  authChannel: 'ba-admin-session',
  roles: [juniorRole],
}
const managerRole = {
  id: 'role-manager',
  name: 'Manager',
  permissions: { collections: { users: { read: true, update: true, delete: true } } },
}
const viewerRole = {
  id: 'role-viewer',
  name: 'Viewer',
  permissions: { collections: { invitations: { read: true } } },
}

function mockHost(role: typeof managerRole | typeof viewerRole, status = 'pending') {
  const update = mock(async ({ data }) => {
    status = data.status
  })
  const payload = {
    db: {},
    collections: { invitations: { customIDType: 'text' } },
    config: { admin: { user: 'users' }, collections: [{ slug: 'users' }] },
    findByID: async ({ collection }: { collection: string }) =>
      collection === 'invitations'
        ? { id: 'inv-1', email: 'recipient@example.test', status, authorizedRoleIds: [role.id] }
        : junior,
    find: async () => ({ docs: [role] }),
    update,
  } as unknown as Payload
  setRegisteredHost(payload, {
    getPayload: async () => payload,
    withAdvisoryLocks: async (_locks, fn) => fn(),
  } as never)
  return { payload, update }
}

describe('invitations.revoke endpoint maps the shared ceiling rule', () => {
  test('ceiling violation from the service becomes 403', async () => {
    const { payload, update } = mockHost(managerRole)
    const res = await revoke!({
      user: junior,
      ...jsonRequestBody({ invitationId: 'inv-1', actor: { type: 'system' } }),
      payload,
    } as never)
    expect(res.status).toBe(403)
    expect(update).not.toHaveBeenCalled()
  })

  test('other service errors stay 400', async () => {
    const { payload } = mockHost(viewerRole, 'expired')
    const res = await revoke!({
      user: junior,
      ...jsonRequestBody({ invitationId: 'inv-1' }),
      payload,
    } as never)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'not pending' })
  })

  test('caller without invitations.delete is rejected before the service runs', async () => {
    const service = mock(async () => ({ ok: true }))
    const res = await revoke!({
      user: {
        id: 'rd-1',
        type: 'human',
        authChannel: 'ba-admin-session',
        roles: [{ name: 'Reader', permissions: { collections: { invitations: { read: true } } } }],
      },
      ...jsonRequestBody({ invitationId: 'inv-1' }),
      payload: registerTestAccessSuite(
        {},
        { invitations: { revoke: service } }
      ) as unknown as Payload,
    } as never)
    expect(res.status).toBe(403)
    expect(service).not.toHaveBeenCalled()
  })
})

describe('REST DELETE beforeDelete hook enforces the same ceiling', () => {
  const beforeDelete = createInvitationsCollection().hooks?.beforeDelete?.[0]
  if (!beforeDelete) throw new Error('missing invitations beforeDelete hook')

  function hookReq(invitationRoleId: string, status: string) {
    const { payload, update } = mockHost(
      invitationRoleId === managerRole.id ? managerRole : viewerRole,
      status
    )
    return { req: { user: junior, payload, t: (k: string) => k }, revokeInvitation: update }
  }

  test.each(['pending', 'expired'])(
    'denies deleting a %s invitation above the caller ceiling (403, no revoke)',
    async (status) => {
      const { req, revokeInvitation } = hookReq(managerRole.id, status)
      const err = await Promise.resolve(beforeDelete({ req, id: 'inv-1' } as never)).catch(
        (e: unknown) => e
      )
      expect(err).toBeInstanceOf(Error)
      expect((err as { status?: number }).status).toBe(403)
      expect(revokeInvitation).not.toHaveBeenCalled()
    }
  )

  test('allows deleting a pending invitation within the ceiling (delegates revoke)', async () => {
    const { req, revokeInvitation } = hookReq(viewerRole.id, 'pending')
    await beforeDelete({ req, id: 'inv-1' } as never)
    expect(revokeInvitation).toHaveBeenCalledTimes(1)
  })
})
