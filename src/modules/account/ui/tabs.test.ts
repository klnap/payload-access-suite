import { describe, expect, test } from 'bun:test'
import { accountDocumentTitleKey, buildAccountStepNav } from './account-route-meta'
import { canChangeAccountPassword } from './can-change-account-password'
import { accountViewPath, parseAccountTabFromPath } from './tabs'

describe('account-tabs paths', () => {
  test('parseAccountTabFromPath', () => {
    expect(parseAccountTabFromPath('/account', '/')).toBe('overview')
    expect(parseAccountTabFromPath('/account/sessions', '/')).toBe('sessions')
    expect(parseAccountTabFromPath('/account/security', '/')).toBe(null)
    expect(parseAccountTabFromPath('/admin/account/sessions', '/admin')).toBe('sessions')
    expect(parseAccountTabFromPath('/collections/users', '/')).toBe(null)
  })

  test('accountViewPath', () => {
    expect(accountViewPath('overview')).toBe('/account')
    expect(accountViewPath('sessions')).toBe('/account/sessions')
  })

  test('account route titles and step nav', () => {
    const labels = { account: 'Account', tab: 'Sessions' }
    expect(accountDocumentTitleKey('overview')).toBe('accessSuite:rbac:accountNav')
    expect(accountDocumentTitleKey('sessions')).toBe('accessSuite:rbac:accountRouteTitleSessions')
    expect(buildAccountStepNav('overview', labels, '/')).toEqual([{ label: 'Account' }])
    expect(buildAccountStepNav('sessions', labels, '/')).toEqual([
      { label: 'Account', url: '/account' },
      { label: 'Sessions' },
    ])
  })

  test('canChangeAccountPassword needs email sign-in and a password', () => {
    expect(canChangeAccountPassword({ emailAndPassword: true, hasPassword: true })).toBe(true)
    expect(canChangeAccountPassword({ emailAndPassword: true, hasPassword: false })).toBe(false)
    expect(canChangeAccountPassword({ emailAndPassword: false, hasPassword: true })).toBe(false)
  })
})
