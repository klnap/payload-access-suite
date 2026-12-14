import { describe, expect, test } from 'bun:test'
import { newId } from '../../src/core/identity/ids'
import { normalizeEmail } from '../../src/shared/email/rendering/email'

describe('Gate E — ID + email', () => {
  test('newId is UUIDv7 never v4', () => {
    for (let i = 0; i < 20; i++) {
      const id = newId()
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/)
      expect(id[14]).toBe('7')
    }
  })

  test('email normalize is ASCII lower+trim', () => {
    expect(normalizeEmail('  Foo@Bar.COM ')).toBe('foo@bar.com')
  })
})
