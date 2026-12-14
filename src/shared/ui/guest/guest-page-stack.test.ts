import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { guestLayoutRoot, guestPage, guestPageHeader } from './guest.styles'

describe('GuestPage compound API', () => {
  test('exports stable class hooks for page shell and header', () => {
    expect(guestPage).toBe('access-guest-page')
    expect(guestPageHeader).toBe('access-guest-page__header')
    expect(guestLayoutRoot).toContain('login')
    expect(guestLayoutRoot).toContain('access-guest-login')
  })

  test('guest layout leaves page and form styling to Payload', () => {
    const styles = readFileSync(
      join(import.meta.dir, '../../../admin/styles/guest-shell.css'),
      'utf8'
    )
    expect(styles).toContain('.access-guest-theme-toggle')
    expect(styles).not.toContain('.template-minimal:has(.access-guest-shell)')
    expect(styles).not.toContain('.access-guest-shell .field-type')
  })

  test('guest-page exposes Header compound part', () => {
    const src = readFileSync(join(import.meta.dir, './guest-page.tsx'), 'utf8')
    expect(src).toContain('Header: GuestPageHeader')
    expect(src).toContain('guestClassName(guestPage, className)')
  })

  test('guest auth links share one component and style hook', () => {
    const link = readFileSync(join(import.meta.dir, './guest-page-back.tsx'), 'utf8')
    const login = readFileSync(
      join(import.meta.dir, '../../../modules/auth/ui/components/login-form.tsx'),
      'utf8'
    )
    expect(link).toContain('guestInlineLink')
    expect(login).toContain('<GuestAuthLink')
    expect(readFileSync(join(import.meta.dir, './guest-page.tsx'), 'utf8')).toContain(
      '<GuestAuthLink'
    )
  })
})
