import { APIError } from 'payload'
import { newId } from '../../../../core/identity/ids'
import { isSuperAdminRole } from '../../../../core/rbac/is-super-admin-role'
import { loadCurrentUserActor } from '../../../../payload/context/current-user-actor'
import {
  getInternalOperation,
  resolveInternalOperationKind,
} from '../../../../payload/context/operation-als'
import { assertRolesAssignable, effectivePermissions } from '../../../rbac/index'
import { type BeforeChangeHook, roleIdsOf, toHookList } from './helpers'
import { userLifecycleGuardHook } from './lifecycle-guard'

type BeforeChangeArgs = Parameters<BeforeChangeHook>[0]

/** Stock create is denied unless a trusted lifecycle operation runs; SuperAdmin and legacy Root are never assigned here. */
async function guardCreate(data: BeforeChangeArgs['data'], req: BeforeChangeArgs['req']) {
  const kind = resolveInternalOperationKind(req.context as Record<string, unknown> | undefined)
  const trustedOperation = getInternalOperation()
  if (kind !== 'USER_CREATE' && kind !== 'BOOTSTRAP' && kind !== 'INVITATION_ACCEPT_PROVISION') {
    throw new Error('User.create stock DENY')
  }
  const mayCreateSuperAdmin =
    trustedOperation?.kind === 'USER_CREATE' && trustedOperation.bootstrapSuperAdmin === true
  for (const id of roleIdsOf((data as { roles?: unknown } | undefined)?.roles)) {
    const role = await req.payload.findByID({
      collection: 'roles',
      id,
      depth: 0,
      overrideAccess: true,
      req,
    })
    if (isSuperAdminRole(role) && !mayCreateSuperAdmin) {
      throw new APIError('Cannot assign SuperAdmin role', 403)
    }
  }
  return { ...data, pasSessionGeneration: newId() }
}

/** Provisioning state and the session generation change only through trusted lifecycle operations. */
function scrubProvisioningFields({
  data,
  operation,
  originalDoc,
  req,
}: BeforeChangeArgs): BeforeChangeArgs['data'] {
  const op = getInternalOperation()
  // The request context is Payload's supported cross-chunk fallback for internal operations.
  // Keep the accepted lifecycle kinds narrow; ordinary Local API and HTTP input still cannot
  // set provisioning state, even if they submit an unrelated operation marker.
  const internalKind = resolveInternalOperationKind(
    req.context as Record<string, unknown> | undefined
  )
  const mayUpdateProvisioning =
    internalKind === 'BOOTSTRAP' ||
    internalKind === 'USER_CREATE' ||
    internalKind === 'USER_PROVISIONING_UPDATE' ||
    internalKind === 'USER_PROVISIONING_FINALIZE' ||
    internalKind === 'INVITATION_ACCEPT_PROVISION'
  if (!mayUpdateProvisioning && data && typeof data === 'object') {
    const scrubbed = { ...data }
    Reflect.deleteProperty(scrubbed, 'provisioningStatus')
    Reflect.deleteProperty(scrubbed, 'provisioningOperationId')
    Reflect.deleteProperty(scrubbed, 'provisioningRequestHash')
    if (op?.kind == null) Reflect.deleteProperty(scrubbed, 'pasSessionGeneration')
    if (
      operation === 'update' &&
      originalDoc &&
      typeof originalDoc === 'object' &&
      (originalDoc as { isActive?: unknown }).isActive !== false &&
      (scrubbed as { isActive?: unknown }).isActive === false
    ) {
      scrubbed.pasSessionGeneration = newId()
    }
    data = scrubbed
  }
  return data
}

/** Ordinary role delegation retains its existing ceiling. */
async function guardRoleAssignment(
  { data, originalDoc, req }: BeforeChangeArgs,
  usersSlug: string
) {
  if (data?.roles === undefined) return
  const kind = resolveInternalOperationKind(req.context)
  if (kind === 'USER_PROVISIONING_FINALIZE' || kind === 'INVITATION_ACCEPT_PROVISION') return
  if (originalDoc?.provisioningStatus !== 'none') {
    throw new APIError('Cannot change roles while user is provisioning', 403)
  }
  const previous = new Set(roleIdsOf(originalDoc.roles))
  const next = new Set(roleIdsOf(data.roles))
  if (next.size === previous.size && [...next].every((id) => previous.has(id))) return
  if (!req.user || !next.size) return
  const roles = []
  for (const id of next) {
    const role = await req.payload.findByID({
      collection: 'roles',
      id,
      depth: 0,
      overrideAccess: true,
      req,
      select: { id: true, pasSystemRole: true, permissions: true },
    })
    if (!isSuperAdminRole(role)) roles.push(role)
  }
  const incoming = roles.filter((role) => !previous.has(String(role.id)))
  const actor = await loadCurrentUserActor(req, usersSlug)
  try {
    // Dropping a role can remove the only explicit denial on an inherited field.
    const combined = effectivePermissions({ roles: roles as never })
    assertRolesAssignable([...incoming, { permissions: combined }] as never, actor as never)
  } catch (error) {
    throw new APIError(error instanceof Error ? error.message : 'Forbidden', 403)
  }
}

export function beforeChangeHooks(
  prev: BeforeChangeHook | BeforeChangeHook[] | undefined,
  usersSlug: string
): BeforeChangeHook[] {
  return [
    ...toHookList(prev),
    async (args) => {
      const { data, operation, originalDoc, req } = args
      if (operation === 'create') return guardCreate(data, req)
      // Email immutable — BA changeEmail disabled; Payload must match.
      const withEmail =
        originalDoc &&
        typeof originalDoc === 'object' &&
        'email' in originalDoc &&
        originalDoc.email != null
          ? { ...data, email: originalDoc.email }
          : data
      const guarded = scrubProvisioningFields({ ...args, data: withEmail })
      await guardRoleAssignment({ ...args, data: guarded }, usersSlug)
      return guarded
    },
    userLifecycleGuardHook(usersSlug),
  ]
}
