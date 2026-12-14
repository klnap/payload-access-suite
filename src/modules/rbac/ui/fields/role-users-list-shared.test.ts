import { describe, expect, test } from 'bun:test'
import { roleUsersListQuery } from './role-users-list-shared'

describe('roleUsersListQuery', () => {
  test('always applies the persisted role constraint', () => {
    expect(roleUsersListQuery('role-1')).toEqual({
      where: { roles: { contains: 'role-1' } },
    })
  })

  test('combines user filters with the role constraint', () => {
    expect(
      roleUsersListQuery('role-1', {
        where: { email: { contains: 'example.com' } },
        page: 2,
      })
    ).toEqual({
      where: {
        and: [{ email: { contains: 'example.com' } }, { roles: { contains: 'role-1' } }],
      },
      page: 2,
    })
  })

  test('keeps the role constraint across list controls and pagination', () => {
    expect(
      roleUsersListQuery('role-1', {
        where: { email: { contains: 'example.com' } },
        search: 'Ada',
        sort: 'email',
        page: 3,
        limit: 25,
      })
    ).toEqual({
      where: {
        and: [{ email: { contains: 'example.com' } }, { roles: { contains: 'role-1' } }],
      },
      search: 'Ada',
      sort: 'email',
      page: 3,
      limit: 25,
    })
  })

  test('resetting user filters retains the role constraint', () => {
    expect(roleUsersListQuery('role-1', { where: {} })).toEqual({
      where: { roles: { contains: 'role-1' } },
    })
  })
})
