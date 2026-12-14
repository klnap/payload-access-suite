import { describe, expect, test } from 'bun:test'
import { sortUnique } from '../../src/core/identity/sort-unique'
import { orderAdvisoryLocks } from '../../src/database/postgres/locks'

describe('Gate E — advisory lock order', () => {
  test('advisory lock order bootstrap → provisioning → email → user → Super Admin → role', () => {
    const ordered = orderAdvisoryLocks([
      { kind: 'ROLE_GUARD', roleId: 'b' },
      { kind: 'SUPER_ADMIN_GUARD' },
      { kind: 'USER_LIFECYCLE_GUARD', userId: 'u1' },
      { kind: 'EMAIL_PROVISION_GUARD', email: 'a@b.c' },
      { kind: 'PROVISIONING_OPERATION_GUARD', operationId: 'op-1' },
      { kind: 'BOOTSTRAP_GUARD' },
      { kind: 'ROLE_GUARD', roleId: 'a' },
    ])
    expect(ordered.map((l) => l.kind)).toEqual([
      'BOOTSTRAP_GUARD',
      'PROVISIONING_OPERATION_GUARD',
      'EMAIL_PROVISION_GUARD',
      'USER_LIFECYCLE_GUARD',
      'SUPER_ADMIN_GUARD',
      'ROLE_GUARD',
      'ROLE_GUARD',
    ])
    expect(
      ordered
        .filter((l) => l.kind === 'ROLE_GUARD')
        .map((l) => (l.kind === 'ROLE_GUARD' ? l.roleId : ''))
    ).toEqual(['a', 'b'])
  })

  test('expire/revoke lock set has no EMAIL', () => {
    const expireLocks = orderAdvisoryLocks([
      { kind: 'USER_LIFECYCLE_GUARD', userId: 'u1' },
      { kind: 'ROLE_GUARD', roleId: 'r2' },
      { kind: 'ROLE_GUARD', roleId: 'r1' },
    ])
    expect(expireLocks.some((l) => l.kind === 'EMAIL_PROVISION_GUARD')).toBe(false)
    expect(expireLocks.map((l) => l.kind)).toEqual([
      'USER_LIFECYCLE_GUARD',
      'ROLE_GUARD',
      'ROLE_GUARD',
    ])
  })

  test('sortUnique for ROLE_GUARD caller∪affected', () => {
    expect(sortUnique(['c', 'a', 'b', 'a'])).toEqual(['a', 'b', 'c'])
  })
})
