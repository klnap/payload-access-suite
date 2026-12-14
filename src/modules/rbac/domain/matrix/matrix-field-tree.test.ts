import { describe, expect, test } from 'bun:test'
import { isDescendantFieldPath, parentFieldPath } from './matrix-field-tree'

describe('parentFieldPath', () => {
  test('nested path', () => {
    expect(parentFieldPath('sync.status')).toBe('sync')
  })

  test('top-level', () => {
    expect(parentFieldPath('sync')).toBeNull()
  })
})

describe('isDescendantFieldPath', () => {
  test('detects prefix', () => {
    expect(isDescendantFieldPath('sync.status', 'sync')).toBe(true)
    expect(isDescendantFieldPath('sync', 'sync')).toBe(false)
  })
})
