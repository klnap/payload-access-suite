import { describe, expect, test } from 'bun:test'
import type { Module } from '../module'
import { validateModuleRegistry } from './module-registry'

describe('module activation requirements', () => {
  const account: Module = { id: 'account', requires: ['sessions'] }
  const sessions: Module = { id: 'sessions' }

  test('accepts dependencies without reordering native resources', () => {
    const registry = [account, sessions]
    validateModuleRegistry(registry)
    expect(registry).toEqual([account, sessions])
  })

  test('rejects duplicate modules', () => {
    expect(() => validateModuleRegistry([account, sessions, sessions])).toThrow(
      /duplicate module id/
    )
  })

  test('rejects missing requirements, including disabled modules', () => {
    expect(() => validateModuleRegistry([account])).toThrow(
      /requires unavailable module "sessions"/
    )
  })

  test('rejects self, repeated and cyclic requirements', () => {
    expect(() => validateModuleRegistry([{ id: 'account', requires: ['account'] }])).toThrow(
      /cannot require itself/
    )
    expect(() =>
      validateModuleRegistry([{ id: 'account', requires: ['sessions', 'sessions'] }, sessions])
    ).toThrow(/repeats required dependency/)
    expect(() =>
      validateModuleRegistry([account, { id: 'sessions', requires: ['account'] }])
    ).toThrow(/dependency cycle/)
  })
})
