import { describe, expect, test } from 'bun:test'
import { adminAbsolutePath, adminAbsoluteUrl } from './admin-absolute-url'

describe('adminAbsoluteUrl', () => {
  test('default admin prefix', () => {
    expect(adminAbsoluteUrl('http://localhost:4000', '/admin', '/login')).toBe(
      'http://localhost:4000/admin/login'
    )
  })

  test('admin at site root', () => {
    expect(adminAbsoluteUrl('http://localhost:4000', '/', '/login')).toBe(
      'http://localhost:4000/login'
    )
    expect(adminAbsolutePath('/', '/invite/accept')).toBe('/invite/accept')
  })

  test('custom admin segment', () => {
    expect(adminAbsoluteUrl('https://cms.test', '/studio', '/reset-password')).toBe(
      'https://cms.test/studio/reset-password'
    )
  })
})
