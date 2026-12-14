import { describe, expect, test } from 'bun:test'
import { findAdminViewRouteConflict } from './admin-view-route-conflict'

describe('findAdminViewRouteConflict', () => {
  const reserved = ['/account', '/account/sessions', '/sign-out']

  test('matches Payload-style case-insensitive and trailing-slash routes', () => {
    expect(findAdminViewRouteConflict({ host: { path: '/ACCOUNT/' } }, reserved)).toBe('/ACCOUNT/')
  })

  test('detects dynamic routes that shadow reserved paths', () => {
    expect(findAdminViewRouteConflict({ host: { path: '/:slug' } }, reserved)).toBe('/:slug')
    expect(findAdminViewRouteConflict({ host: { path: '/account/:tab' } }, reserved)).toBe(
      '/account/:tab'
    )
  })

  test('respects exact routes and path segment boundaries', () => {
    expect(findAdminViewRouteConflict({ host: { path: '/account', exact: true } }, reserved)).toBe(
      '/account'
    )
    expect(findAdminViewRouteConflict({ host: { path: '/accountant' } }, reserved)).toBeUndefined()
    expect(
      findAdminViewRouteConflict({ host: { path: '/account/:tab', exact: true } }, ['/account'])
    ).toBeUndefined()
  })

  test('handles optional and required variadic route segments', () => {
    expect(
      findAdminViewRouteConflict({ host: { path: '/account/:tab*', exact: true } }, ['/account'])
    ).toBe('/account/:tab*')
    expect(
      findAdminViewRouteConflict({ host: { path: '/account/:tab+', exact: true } }, ['/account'])
    ).toBeUndefined()
    expect(
      findAdminViewRouteConflict({ host: { path: '/account/:tab+', exact: true } }, [
        '/account/sessions',
      ])
    ).toBe('/account/:tab+')
  })

  test('respects strict trailing slashes', () => {
    expect(
      findAdminViewRouteConflict({ host: { path: '/account/', strict: true } }, [
        '/account/sessions',
      ])
    ).toBe('/account/')
    expect(
      findAdminViewRouteConflict({ host: { path: '/account/', strict: true } }, ['/account'])
    ).toBeUndefined()
    expect(
      findAdminViewRouteConflict({ host: { path: '/account/', exact: true, strict: true } }, [
        '/account',
      ])
    ).toBeUndefined()
  })

  test('allows unrelated dynamic routes', () => {
    expect(findAdminViewRouteConflict({ host: { path: '/posts/:id' } }, reserved)).toBeUndefined()
    expect(
      findAdminViewRouteConflict({ host: { path: '/account/:tab.json' } }, ['/account/sessions'])
    ).toBeUndefined()
    expect(
      findAdminViewRouteConflict({ host: { path: '/account/pre-:tab' } }, ['/account/pre-sessions'])
    ).toBe('/account/pre-:tab')
  })

  test('respects case-sensitive and strict route options', () => {
    expect(
      findAdminViewRouteConflict({ host: { path: '/ACCOUNT', sensitive: true } }, ['/account'])
    ).toBeUndefined()
    expect(
      findAdminViewRouteConflict({ host: { path: '/account/', exact: true, strict: true } }, [
        '/account',
      ])
    ).toBeUndefined()
  })
})
