import { describe, expect, test } from 'bun:test'
import {
  accessCollectionListPath,
  listSearchParamsWithoutView,
  parseAccessTabFromPath,
  parseAccessViewParam,
} from './access-paths'

describe('access-paths', () => {
  test('parseAccessViewParam', () => {
    expect(parseAccessViewParam({ view: 'users' })).toBe('users')
    expect(parseAccessViewParam({ view: 'roles' })).toBe('roles')
    expect(parseAccessViewParam({})).toBe(null)
    expect(parseAccessViewParam({ view: 'nope' })).toBe(null)
  })

  test('listSearchParamsWithoutView', () => {
    expect(listSearchParamsWithoutView({ view: 'users', page: '2' })).toEqual({ page: '2' })
  })

  test('accessCollectionListPath', () => {
    expect(accessCollectionListPath('users')).toBe('/collections/users')
  })

  test('access list paths use the resolved admin.user slug for the users tab', () => {
    expect(accessCollectionListPath('users', 'admins')).toBe('/collections/admins')
    expect(accessCollectionListPath('roles', 'admins')).toBe('/collections/roles')
    expect(parseAccessTabFromPath('/collections/admins/abc', '/', 'admins')).toBe('users')
  })

  test('parseAccessTabFromPath includes document routes', () => {
    expect(parseAccessTabFromPath('/collections/users/abc', '/')).toBe('users')
  })
})
