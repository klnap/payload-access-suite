import { createHash } from 'node:crypto'
import type { AdvisoryLock } from './types'

const KIND_ORDER = {
  BOOTSTRAP_GUARD: -2,
  PROVISIONING_OPERATION_GUARD: -1,
  EMAIL_PROVISION_GUARD: 0,
  USER_LIFECYCLE_GUARD: 1,
  SUPER_ADMIN_GUARD: 2,
  ROLE_GUARD: 3,
} satisfies Record<AdvisoryLock['kind'], number>

/** Canonical order: PROVISIONING OPERATION → EMAIL → USER → SUPER ADMIN → ROLE(sorted). Dedupes identical locks. */
export function orderAdvisoryLocks(locks: readonly AdvisoryLock[]): AdvisoryLock[] {
  const seen = new Set<string>()
  const unique: AdvisoryLock[] = []
  for (const lock of locks) {
    const key = advisoryLockMaterial(lock)
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(lock)
  }
  return unique.sort((a: AdvisoryLock, b: AdvisoryLock) => {
    const ka = KIND_ORDER[a.kind]
    const kb = KIND_ORDER[b.kind]
    if (ka !== kb) return ka - kb
    if (a.kind === 'PROVISIONING_OPERATION_GUARD' && b.kind === 'PROVISIONING_OPERATION_GUARD') {
      return a.operationId.localeCompare(b.operationId)
    }
    if (a.kind === 'ROLE_GUARD' && b.kind === 'ROLE_GUARD') {
      return a.roleId.localeCompare(b.roleId)
    }
    if (a.kind === 'EMAIL_PROVISION_GUARD' && b.kind === 'EMAIL_PROVISION_GUARD') {
      return a.email.localeCompare(b.email)
    }
    if (a.kind === 'USER_LIFECYCLE_GUARD' && b.kind === 'USER_LIFECYCLE_GUARD') {
      return a.userId.localeCompare(b.userId)
    }
    return 0
  })
}

/** Stable 63-bit key for `pg_advisory_xact_lock`. Every session that takes a lock derives it here. */
export function advisoryLockKey(lock: AdvisoryLock): string {
  return advisoryKeyForMaterial(advisoryLockMaterial(lock))
}

function advisoryLockMaterial(lock: AdvisoryLock): string {
  switch (lock.kind) {
    case 'PROVISIONING_OPERATION_GUARD':
      return `provisioning:${lock.operationId}`
    case 'EMAIL_PROVISION_GUARD':
      return `email:${lock.email}`
    case 'USER_LIFECYCLE_GUARD':
      return `user:${lock.userId}`
    case 'ROLE_GUARD':
      return `role:${lock.roleId}`
    case 'BOOTSTRAP_GUARD':
      return 'bootstrap-super-admin'
    case 'SUPER_ADMIN_GUARD':
      return 'super-admin'
  }
}

/** Same derivation for resources outside the Access Suite lock kinds (for example one API token row). */
export function advisoryKeyForMaterial(material: string): string {
  const buf = createHash('sha256').update(material).digest()
  return (buf.readBigUInt64BE(0) & BigInt('0x7fffffffffffffff')).toString()
}
