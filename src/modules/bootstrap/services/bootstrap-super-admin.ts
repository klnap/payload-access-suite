import type { Payload } from 'payload'
import { isStrongPassword, passwordPolicyMessage } from '../../../core/identity/password-policy'
import { normalizePersonName, PERSON_NAME_REQUIREMENT } from '../../../core/identity/person-name'
import { provisioningOperationId } from '../../../core/identity/provisioning-id'
import { nativeRecordId } from '../../../payload/collections/record-id'
import { resolveUsersSlugFromPayload } from '../../../payload/collections/resolve-users-slug'
import { getAccessSuite } from '../../../payload/context/access-suite-surface'
import { getRegisteredHost } from '../../../payload/context/host-registry'
import { runWithInternalOperation } from '../../../payload/context/operation-als'
import { normalizeEmail } from '../../../shared/email/rendering/email'
import { applicationUserData, assertUserCreatable } from '../../users/index'
import { isSuperAdminBootstrapAllowed, MISSING_SUPER_ADMIN_PROD_MESSAGE } from '../config/bootstrap'
import { ensureSuperAdminRole } from './ensure-super-admin-role'
import { hasSuperAdmin } from './has-super-admin'

export type BootstrapSuperAdminInput = {
  email: string
  password: string
  firstName: string
  lastName: string
  /** Application-owned fields of the host users collection, for a host whose users have required fields. */
  data?: Record<string, unknown>
}

export type BootstrapSuperAdminResult = {
  roleId: string | number
  userId: string | number
  credentialReused: boolean
}

/**
 * Create SuperAdmin role + first active member (password set, no invitation).
 * CLI may set PAS_BOOTSTRAP=1 to run under production NODE_ENV. Trusted callers
 * supply the password explicitly so an interrupted bootstrap can be resumed safely.
 */
export async function bootstrapSuperAdmin(
  payload: Payload,
  input: BootstrapSuperAdminInput
): Promise<BootstrapSuperAdminResult> {
  if (!isSuperAdminBootstrapAllowed()) {
    throw new Error(MISSING_SUPER_ADMIN_PROD_MESSAGE)
  }

  if (await hasSuperAdmin(payload)) {
    throw new Error('Super Admin bootstrap already initialized')
  }

  const email = normalizeEmail(input.email)
  if (!email) {
    throw new Error('email required')
  }
  if (!input.password) throw new Error('Super Admin bootstrap requires an explicit password')
  const password = input.password.trim()
  if (!isStrongPassword(password)) throw new Error(passwordPolicyMessage())

  const usersSlug = resolveUsersSlugFromPayload(payload)
  const liveInvite =
    payload.collections.invitations &&
    (await payload.find({
      collection: 'invitations',
      where: {
        and: [{ email: { equals: email } }, { status: { equals: 'pending' } }],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    }))
  if (liveInvite && liveInvite.docs.length > 0) {
    throw new Error(
      'A pending invitation already exists for this email. Revoke it first or use another email.'
    )
  }

  const firstName = normalizePersonName(input.firstName)
  const lastName = normalizePersonName(input.lastName)
  if (!firstName || !lastName)
    throw new Error(`firstName and lastName are required: each ${PERSON_NAME_REQUIREMENT}`)

  // Validated once and read once: what is checked is what is stored.
  const userData = applicationUserData(payload, usersSlug, input.data)

  const role = await ensureSuperAdminRole(payload)
  const host = getRegisteredHost(payload)
  return host.withAdvisoryLocks([{ kind: 'BOOTSTRAP_GUARD' }], async () => {
    if (await hasSuperAdmin(payload, usersSlug))
      throw new Error('Super Admin bootstrap already initialized')
    const key = `super-admin-bootstrap:${email}`
    const { docs: members } = await payload.find({
      collection: usersSlug,
      where: { roles: { contains: role.id } },
      trash: true,
      limit: 2,
      depth: 0,
      overrideAccess: true,
    })
    const pending = members[0]
    if (
      members.length > 0 &&
      (members.length !== 1 ||
        pending?.provisioningOperationId !== provisioningOperationId('key', key) ||
        pending?.isActive !== false ||
        pending?.provisioningStatus !== 'provisioning' ||
        pending?.deletedAt != null)
    ) {
      throw new Error('Super Admin state is inconsistent')
    }
    return runWithInternalOperation({ kind: 'BOOTSTRAP' }, async () => {
      if (!pending) {
        await assertUserCreatable(host, payload, usersSlug, {
          email,
          firstName,
          lastName,
          roleIds: [],
          data: userData,
        })
      }
      const accessSuite = getAccessSuite(payload)
      const created = await accessSuite.users.create({
        email,
        firstName,
        lastName,
        data: userData,
        roleIds: [role.id],
        skipInvite: true,
        idempotencyKey: key,
      })
      if (!('id' in created)) throw new Error('Bootstrap failed to provision a user')
      const userId = String(created.id)
      const credentialReused = await accessSuite.users.hasPasswordLogin({ userId })
      await accessSuite.passwords.set({ userId, password })

      // Activation is the final step: an incomplete bootstrap anchor remains inactive and
      // can be resumed safely without replacing credentials that were already persisted.
      await runWithInternalOperation(
        {
          kind: 'USER_PROVISIONING_FINALIZE',
          model: 'users',
          targetId: userId,
          fields: ['roles', 'isActive', 'provisioningStatus'],
        },
        async () => {
          await payload.update({
            collection: usersSlug,
            id: userId,
            data: { roles: [role.id], isActive: true, provisioningStatus: 'none' },
            overrideAccess: true,
            context: { pasOp: 'USER_PROVISIONING_FINALIZE' },
          })
        }
      )

      return {
        roleId: role.id,
        userId: nativeRecordId(payload, usersSlug, userId),
        credentialReused,
      }
    })
  })
}

/** Initialize the system role and require administrative admission in production. */
export async function assertSuperAdminOrAllowBootstrap(payload: Payload): Promise<void> {
  await ensureSuperAdminRole(payload)
  if (isSuperAdminBootstrapAllowed() || (await hasSuperAdmin(payload))) return
  throw new Error(MISSING_SUPER_ADMIN_PROD_MESSAGE)
}
