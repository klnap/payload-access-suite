import { describe, expect, test } from 'bun:test'
import { newId } from '../../../core/identity/ids'
import { canAccessAdmin, intersectAccess } from '../../../modules/rbac/access/can'
import { normalizeEmail } from './email'

describe('uuid v7', () => {
  test('newId is v7', () => {
    const id = newId()
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(id[14]).toBe('7')
  })
})

describe('email', () => {
  test('normalize lower+trim', () => {
    expect(normalizeEmail('  A@B.C  ')).toBe('a@b.c')
  })
})

describe('intersectAccess', () => {
  test('false wins', () => {
    expect(intersectAccess(false, true)).toBe(false)
    expect(intersectAccess(true, false)).toBe(false)
  })

  test('Where ∩ true = Where', () => {
    const w = { id: { equals: '1' } }
    expect(intersectAccess(w, true)).toEqual(w)
  })
})

describe('canAccessAdmin', () => {
  test('root role', () => {
    expect(
      canAccessAdmin({
        isActive: true,
        authChannel: 'ba-admin-session',
        roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }],
      })
    ).toBe(true)
  })
})
