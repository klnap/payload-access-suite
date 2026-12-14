import { describe, expect, test } from 'bun:test'
import type { CollectionConfig } from 'payload'
import { resolveUsersSlug } from './resolve-users-slug'

const Users = { slug: 'users' } as CollectionConfig

describe('resolveUsersSlug', () => {
  test('uses admin.user when users option omitted', () => {
    expect(resolveUsersSlug({ admin: { user: 'staff' } })).toBe('staff')
  })

  test('falls back to users when no admin.user', () => {
    expect(resolveUsersSlug({ admin: {} })).toBe('users')
    expect(resolveUsersSlug({})).toBe('users')
  })

  test('uses the native admin.user slug as the canonical host setting', () => {
    expect(resolveUsersSlug({ admin: { user: 'staff' } }, Users)).toBe('staff')
  })
})
