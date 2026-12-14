import { describe, expect, test } from 'bun:test'
import { isPermissionsSubset } from './subset'

describe('isPermissionsSubset with non-boolean grants', () => {
  test('a truthy string grant above the ceiling is refused, not ignored', () => {
    expect(
      isPermissionsSubset(
        { collections: { users: { update: 'yes' } } },
        { collections: { users: { read: true } } }
      )
    ).toBe(false)
  })

  test('a truthy string grant is refused even when the ceiling covers the op', () => {
    expect(
      isPermissionsSubset(
        { collections: { users: { update: 'yes' } } },
        { collections: { users: { update: true } } }
      )
    ).toBe(false)
  })

  test('a non-boolean field flag is refused', () => {
    expect(
      isPermissionsSubset(
        { collections: { users: { fields: { email: { update: 'yes' } } } } },
        { collections: { users: { update: true, fields: { email: { update: true } } } } }
      )
    ).toBe(false)
  })

  test('boolean subsets are unchanged', () => {
    expect(
      isPermissionsSubset(
        { collections: { users: { read: true, update: false } } },
        { collections: { users: { read: true } } }
      )
    ).toBe(true)
  })
})
