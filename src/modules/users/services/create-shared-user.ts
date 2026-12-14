import type { Payload } from 'payload'
import type { AuthUsersFacade } from '../../../better-auth/auth-users'
import { newId } from '../../../core/identity/ids'
import { normalizePersonName, PERSON_NAME_REQUIREMENT } from '../../../core/identity/person-name'
import {
  provisioningOperationId,
  provisioningRequestHash,
  userDataDigest,
} from '../../../core/identity/provisioning-id'
import { sortUnique } from '../../../core/identity/sort-unique'
import { isSuperAdminRole } from '../../../core/rbac/is-super-admin-role'
import { orderAdvisoryLocks } from '../../../database/postgres/locks'
import { nativeRecordId } from '../../../payload/collections/record-id'
import { resolveUsersSlugFromPayload } from '../../../payload/collections/resolve-users-slug'
import {
  getInternalOperation,
  runWithInternalOperation,
} from '../../../payload/context/operation-als'
import { hostPayload } from '../../../payload/context/payload-host'
import type { HostRuntimeDeps } from '../../../plugin/runtime/types'
import { normalizeEmail } from '../../../shared/email/rendering/email'
import { applicationUserData } from './application-user-data'
import { assertUserCreatable } from './validate-user-data'

const createOpContext = { pasOp: 'USER_CREATE' as const }

export type CreateSharedUserInput = {
  email: string
  firstName: string
  lastName: string
  roleIds: Array<string | number>
  /**
   * Application-owned user fields (the host's own `users` fields). Managed fields are refused.
   * Payload validates the values natively when the user is created.
   */
  data?: Record<string, unknown>
  /** Exactly one of idempotencyKey | id (stable operation identity for retries). */
  idempotencyKey?: string
  id?: string | number
  /**
   * Bootstrap / provision without invitation.
   * User ends active with roles; caller may setPassword immediately.
   */
  skipInvite?: boolean
}

type InvitationLifecycleOperations = {
  issueInviteReset: (
    host: HostRuntimeDeps,
    facade: AuthUsersFacade,
    args: {
      email: string
      firstName: string
      lastName: string
      userData: Record<string, unknown>
      roleIds: string[]
      reason: 'create'
    }
  ) => Promise<{ invitationId: string; inviteUrl: string; emailSent: boolean }>
  abandonInviteProvisioningUser: (
    host: HostRuntimeDeps,
    userId: string | null | undefined
  ) => Promise<void>
}

/** Invitation path of `createSharedUser`: validates, then records the invitation. Creates no user row. */
async function issueUserInvitation(
  host: HostRuntimeDeps,
  facade: AuthUsersFacade,
  invitations: InvitationLifecycleOperations,
  payload: Payload,
  usersSlug: string,
  input: {
    email: string
    firstName: string
    lastName: string
    roleIds: string[]
    userData: Record<string, unknown>
  }
) {
  const { email, firstName, lastName, roleIds, userData } = input
  // Any existing row (active or legacy provisioning anchor) blocks a new invitation; nothing is deleted here.
  const byEmail = await payload.find({
    collection: usersSlug,
    where: { email: { equals: email } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  if (byEmail.docs.length > 0) {
    throw new Error('email already provisioned')
  }

  const liveInvite = await payload.find({
    collection: 'invitations',
    where: {
      and: [{ email: { equals: email } }, { status: { equals: 'pending' } }],
    },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  if (liveInvite.docs.length > 0) {
    throw new Error('live invitation exists for email')
  }

  for (const rid of roleIds) {
    const role = await payload.findByID({
      collection: 'roles',
      id: rid,
      depth: 0,
      overrideAccess: true,
    })
    if (!role) throw new Error('role not found')
    if (isSuperAdminRole(role as { name?: string })) {
      throw new Error('cannot assign SuperAdmin via invitation')
    }
  }

  await assertUserCreatable(host, payload, usersSlug, {
    email,
    firstName,
    lastName,
    roleIds,
    data: userData,
  })
  const issued = await invitations.issueInviteReset(host, facade, {
    email,
    firstName,
    lastName,
    userData,
    roleIds,
    reason: 'create',
  })

  return {
    email,
    invitationId: issued.invitationId,
    inviteUrl: issued.inviteUrl,
    emailSent: issued.emailSent,
  }
}

/** Phase C of direct provisioning: activate the anchor under the lifecycle locks once its fences still hold. */
async function finalizeProvisionedUser(
  host: HostRuntimeDeps,
  input: {
    userId: string
    operationId: string
    requestHash: string
    email: string
    roleIds: string[]
    roles: Array<string | number>
  }
) {
  const { userId, operationId, requestHash, email, roleIds, roles } = input
  await host.withAdvisoryLocks(
    orderAdvisoryLocks([
      { kind: 'EMAIL_PROVISION_GUARD', email },
      { kind: 'USER_LIFECYCLE_GUARD', userId },
      ...roleIds.map((roleId) => ({
        kind: 'ROLE_GUARD' as const,
        roleId,
      })),
    ]),
    async () =>
      runWithInternalOperation(
        {
          kind: 'USER_PROVISIONING_FINALIZE',
          model: 'users',
          targetId: userId,
          fields: ['roles', 'isActive', 'provisioningStatus'],
        },
        async () => {
          const payload = await hostPayload(host)
          const usersSlug = resolveUsersSlugFromPayload(payload)
          const anchor = (await payload.findByID({
            collection: usersSlug,
            id: userId,
            depth: 0,
            overrideAccess: true,
          })) as {
            provisioningStatus?: string
            isActive?: boolean
            provisioningOperationId?: string
            provisioningRequestHash?: string
          } | null
          if (
            anchor?.provisioningStatus === 'none' &&
            anchor.provisioningOperationId === operationId &&
            anchor.provisioningRequestHash === requestHash
          ) {
            return
          }
          if (
            anchor?.provisioningStatus !== 'provisioning' ||
            anchor.isActive !== false ||
            anchor.provisioningOperationId !== operationId ||
            anchor.provisioningRequestHash !== requestHash
          ) {
            throw new Error('Phase C fence failed')
          }
          await payload.update({
            collection: usersSlug,
            id: userId,
            data: {
              roles,
              isActive: true,
              provisioningStatus: 'none',
            },
            overrideAccess: true,
            context: { pasOp: 'USER_PROVISIONING_FINALIZE' },
          })
        }
      )
  )
}

export function createCreateSharedUser(
  host: HostRuntimeDeps,
  facade: AuthUsersFacade,
  invitations: InvitationLifecycleOperations
) {
  return async function createSharedUser(input: CreateSharedUserInput) {
    if (Object.hasOwn(input, 'roleId')) {
      throw new Error('roleId is unsupported; use roleIds')
    }
    const email = normalizeEmail(input.email)
    const firstName = normalizePersonName(input.firstName)
    const lastName = normalizePersonName(input.lastName)
    if (!firstName) throw new Error(`firstName required: ${PERSON_NAME_REQUIREMENT}`)
    if (!lastName) throw new Error(`lastName required: ${PERSON_NAME_REQUIREMENT}`)
    if (Object.hasOwn(input, 'fullName'))
      throw new Error('fullName is unsupported; use firstName and lastName')
    if (!input.skipInvite && (input.id !== undefined || input.idempotencyKey !== undefined)) {
      throw new Error('id and idempotencyKey require skipInvite: true')
    }
    const payload = await hostPayload(host)
    const usersSlug = resolveUsersSlugFromPayload(payload)
    const roleIds = sortUnique(
      (input.roleIds ?? []).map((id) => String(nativeRecordId(payload, 'roles', id)))
    )
    const roles = roleIds.map((id) => nativeRecordId(payload, 'roles', id))
    if (roleIds.length === 0) throw new Error('roleIds required')

    const userData = applicationUserData(payload, usersSlug, input.data)

    // Invitation path: records the invitation only. No user row and no Better Auth account until acceptance.
    if (!input.skipInvite) {
      return issueUserInvitation(host, facade, invitations, payload, usersSlug, {
        email,
        firstName,
        lastName,
        roleIds,
        userData,
      })
    }

    // skipInvite: true path (bootstrap / direct user creation)
    const bootstrapSuperAdmin = getInternalOperation()?.kind === 'BOOTSTRAP'
    const customIdType = payload.collections[usersSlug]?.customIDType
    const explicitId =
      input.id === undefined ? undefined : nativeRecordId(payload, usersSlug, input.id)
    if (explicitId !== undefined) {
      if (input.idempotencyKey !== undefined) {
        throw new Error('provide only one of idempotencyKey | id')
      }
      if (!customIdType && !payload.db.allowIDOnCreate) {
        throw new Error(
          'Explicit user IDs require a custom ID field or postgresAdapter.allowIDOnCreate; use idempotencyKey for native IDs'
        )
      }
    }
    const userId = explicitId === undefined ? undefined : String(explicitId)
    if (input.idempotencyKey !== undefined && !input.idempotencyKey.trim()) {
      throw new Error('idempotencyKey must not be empty')
    }
    const operationId =
      input.idempotencyKey !== undefined
        ? provisioningOperationId('key', input.idempotencyKey)
        : userId !== undefined
          ? provisioningOperationId('id', userId)
          : newId()
    const requestHash = provisioningRequestHash({
      email,
      firstName,
      lastName,
      roleIds,
      ...(Object.keys(userData).length > 0 ? { dataDigest: userDataDigest(userData) } : {}),
    })

    function existingResult(
      row: {
        id: string | number
        email: string
        provisioningStatus?: string
        provisioningRequestHash?: string
      },
      persistedOperationId: string
    ) {
      if (
        (userId !== undefined && String(row.id) !== userId) ||
        row.provisioningRequestHash !== requestHash ||
        normalizeEmail(row.email) !== email
      ) {
        throw new Error('idempotency hash mismatch')
      }
      if (row.provisioningStatus !== 'none' && row.provisioningStatus !== 'provisioning') {
        throw new Error('idempotency ownership mismatch')
      }
      return {
        mode: row.provisioningStatus === 'none' ? ('done' as const) : ('resume' as const),
        id: row.id,
        email,
        operationId: persistedOperationId,
      }
    }

    const phaseA = await host.withAdvisoryLocks(
      orderAdvisoryLocks([
        { kind: 'EMAIL_PROVISION_GUARD', email },
        ...(input.idempotencyKey === undefined
          ? []
          : [{ kind: 'PROVISIONING_OPERATION_GUARD' as const, operationId }]),
        ...(userId === undefined ? [] : [{ kind: 'USER_LIFECYCLE_GUARD' as const, userId }]),
        ...roleIds.map((roleId) => ({
          kind: 'ROLE_GUARD' as const,
          roleId,
        })),
      ]),
      async () =>
        runWithInternalOperation(
          {
            kind: 'USER_CREATE',
            model: 'users',
            ...(userId === undefined ? {} : { targetId: userId }),
            fields: [
              'id',
              'email',
              'firstName',
              'lastName',
              'roles',
              'isActive',
              'provisioningStatus',
              'provisioningOperationId',
              'provisioningRequestHash',
            ],
            provisioningOperationId: operationId,
            ...(bootstrapSuperAdmin ? { bootstrapSuperAdmin: true as const } : {}),
          },
          async () => {
            const byOp = await payload.find({
              collection: usersSlug,
              where: { provisioningOperationId: { equals: operationId } },
              limit: 1,
              depth: 0,
              overrideAccess: true,
            })
            const existingOp = byOp.docs[0] as
              | {
                  id: string | number
                  email: string
                  provisioningStatus?: string
                  provisioningRequestHash?: string
                }
              | undefined
            if (existingOp) return existingResult(existingOp, operationId)

            const byEmail = await payload.find({
              collection: usersSlug,
              where: { email: { equals: email } },
              limit: 1,
              depth: 0,
              overrideAccess: true,
            })
            if (byEmail.docs.length > 0) {
              const existing = byEmail.docs[0] as {
                id: string | number
                email: string
                provisioningStatus?: string
                isActive?: boolean
                provisioningOperationId?: string
                provisioningRequestHash?: string
              }
              const legacyOperationId = existing.provisioningOperationId
              if (
                existing.provisioningRequestHash &&
                legacyOperationId &&
                /^[a-f0-9]{64}$/.test(legacyOperationId)
              ) {
                if (userId !== undefined && userId === String(existing.id)) {
                  return existingResult(existing, legacyOperationId)
                }
                throw new Error(
                  'Legacy caller-scoped provisioning record exists; reconcile it by its existing user ID'
                )
              }
              if (bootstrapSuperAdmin || existing.provisioningRequestHash)
                throw new Error('email already provisioned')
              const isOrphanAnchor =
                existing.provisioningStatus === 'provisioning' && existing.isActive === false
              if (!isOrphanAnchor || existing.id == null) {
                throw new Error('email already provisioned')
              }
              await invitations.abandonInviteProvisioningUser(host, String(existing.id))
            }

            for (const rid of roleIds) {
              const role = await payload.findByID({
                collection: 'roles',
                id: rid,
                depth: 0,
                overrideAccess: true,
              })
              if (!role) throw new Error('role not found')
              if (isSuperAdminRole(role as { name?: string }) && !bootstrapSuperAdmin) {
                throw new Error('cannot assign SuperAdmin via User.create')
              }
            }

            const created = await payload.create({
              collection: usersSlug,
              data: {
                ...userData,
                ...(explicitId === undefined ? {} : { id: explicitId }),
                email,
                firstName,
                lastName,
                roles,
                isActive: false,
                emailVerified: true,
                provisioningStatus: 'provisioning',
                provisioningOperationId: operationId,
                provisioningRequestHash: requestHash,
              },
              overrideAccess: true,
              context: { ...createOpContext },
            })
            return { mode: 'created' as const, id: created.id, email, operationId }
          }
        )
    )

    if (phaseA.mode === 'done') {
      return { id: phaseA.id, email: phaseA.email }
    }

    const sharedId = String(phaseA.id)

    // SuperAdmin bootstrap keeps its provisioning anchor inactive until a Better Auth credential exists.
    if (bootstrapSuperAdmin) {
      return { id: phaseA.id, email }
    }

    // Immediate activation (bootstrap / provision without invitation)
    await finalizeProvisionedUser(host, {
      userId: sharedId,
      operationId: phaseA.operationId,
      requestHash,
      email,
      roleIds,
      roles,
    })

    return { id: phaseA.id, email }
  }
}
