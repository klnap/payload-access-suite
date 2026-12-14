import type { Payload } from 'payload'
import {
  SUPER_ADMIN_ROLE_NAME,
  SUPER_ADMIN_SYSTEM_ROLE,
} from '../../../core/rbac/is-super-admin-role'
import { getRegisteredHost } from '../../../payload/context/host-registry'
import { runWithInternalOperation } from '../../../payload/context/operation-als'

export async function findSuperAdminRole(payload: Payload) {
  const { docs } = await payload.find({
    collection: 'roles',
    where: { pasSystemRole: { equals: SUPER_ADMIN_SYSTEM_ROLE } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  return docs[0]
}

export async function ensureSuperAdminRole(payload: Payload) {
  return getRegisteredHost(payload).withAdvisoryLocks([{ kind: 'BOOTSTRAP_GUARD' }], async () => {
    const found = await findSuperAdminRole(payload)
    if (found) return { id: found.id as string | number, created: false }
    const role = await runWithInternalOperation({ kind: 'BOOTSTRAP' }, () =>
      payload.create({
        collection: 'roles',
        data: { name: SUPER_ADMIN_ROLE_NAME, pasSystemRole: SUPER_ADMIN_SYSTEM_ROLE },
        overrideAccess: true,
      })
    )
    return { id: role.id as string | number, created: true }
  })
}
