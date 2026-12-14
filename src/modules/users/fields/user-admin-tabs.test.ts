import { describe, expect, test } from 'bun:test'
import type { Field } from 'payload'
import {
  applyUserAdminTabsLayout,
  buildUserAdminTabsField,
  isUserAdminTabsField,
  mergeUserAdminTabsField,
  userIdentityUiField,
} from './user-admin-tabs'

const mockT = (key: string) => key.replace(/^accessSuite:rbac:/, '')
const labelArgs = {
  i18n: { language: 'en', fallbackLanguage: 'en', t: mockT },
  t: mockT,
}

function tabLabel(tab: { label?: unknown } | undefined): string {
  const label = tab?.label
  return typeof label === 'function' ? (label as (args: typeof labelArgs) => string)(labelArgs) : ''
}

describe('user admin tabs field', () => {
  test('Account tab has identity only; roles stay in root for sidebar', () => {
    const fields = applyUserAdminTabsLayout([
      {
        name: 'roles',
        type: 'relationship',
        relationTo: 'roles',
        admin: { position: 'sidebar' },
      },
      { name: 'isActive', type: 'checkbox', admin: { position: 'sidebar' } },
    ])
    const tabs = fields.find(isUserAdminTabsField)
    const account = tabs?.tabs?.[0]
    const names = account?.fields?.map((f) => ('name' in f ? f.name : f.type)) ?? []
    expect(tabLabel(account)).toBe('accountNav')
    expect(names).toEqual(['identity'])
    expect(fields.some((f) => 'name' in f && f.name === 'roles')).toBe(true)
    const security = tabs?.tabs?.[2]
    expect(security?.fields?.some((f) => 'name' in f && f.name === 'authAccountInsightsUi')).toBe(
      false
    )
    expect(security?.fields?.some((f) => 'name' in f && f.name === 'transferSuperAdmin')).toBe(
      false
    )
    expect(fields.some((f) => 'name' in f && f.name === 'authAccountInsightsUi')).toBe(false)
  })

  test('buildUserAdminTabsField includes Security without sign-in methods', () => {
    const tabs = buildUserAdminTabsField([userIdentityUiField()])
    expect(isUserAdminTabsField(tabs)).toBe(true)
    const labels = tabs.tabs?.map((t) => tabLabel(t)) ?? []
    expect(labels).toEqual(['accountNav', 'accountTabSessions', 'accountTabSecurity'])
    const security = tabs.tabs?.[2]
    expect(security?.fields?.some((f) => 'name' in f && f.name === 'authAccountInsightsUi')).toBe(
      false
    )
    expect(security?.fields?.some((f) => 'name' in f && f.name === 'transferSuperAdmin')).toBe(
      false
    )
    expect(security?.fields?.some((f) => 'name' in f && f.name === 'sendPasswordReset')).toBe(true)
  })

  test('mergeUserAdminTabsField drops root identity and places tabs first in main column', () => {
    const hidden: Field = { name: 'avatar', type: 'text', admin: { hidden: true } }
    const tabs = buildUserAdminTabsField([userIdentityUiField()])
    const next = mergeUserAdminTabsField([hidden, userIdentityUiField()], tabs)
    expect(next.some((f) => 'name' in f && f.name === 'identity')).toBe(false)
    expect(next[0]?.type).toBe('tabs')
    const account = next[0]?.tabs?.[0]
    expect(account?.fields?.some((f) => 'name' in f && f.name === 'identity')).toBe(true)
  })

  test('mergeUserAdminTabsField removes duplicate tabs and sidebar sendPasswordReset', () => {
    const oldTabs = buildUserAdminTabsField([userIdentityUiField()])
    const reset: Field = { name: 'sendPasswordReset', type: 'ui' }
    const next = mergeUserAdminTabsField(
      [oldTabs, reset],
      buildUserAdminTabsField([userIdentityUiField()])
    )
    const names = next.flatMap((f) => ('name' in f ? [f.name] : []))
    expect(names).not.toContain('sendPasswordReset')
    expect(next.filter(isUserAdminTabsField).length).toBe(1)
  })
})
