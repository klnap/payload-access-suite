import { describe, expect, test } from 'bun:test'
import { readPasswordTokenFromQuery } from './password-token-from-query'

describe('readPasswordTokenFromQuery', () => {
  test('reads the single token query parameter', () => {
    expect(readPasswordTokenFromQuery('?token=abc123')).toBe('abc123')
  })

  test('rejects missing, empty and duplicate values', () => {
    expect(readPasswordTokenFromQuery('')).toBeNull()
    expect(readPasswordTokenFromQuery('?id=1')).toBeNull()
    expect(readPasswordTokenFromQuery('?token=')).toBeNull()
    expect(readPasswordTokenFromQuery('?token=a&token=b')).toBeNull()
  })

  test('ignores the legacy fragment format', () => {
    expect(readPasswordTokenFromQuery('#token=abc123')).toBeNull()
  })
})
