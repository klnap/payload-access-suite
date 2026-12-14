import { describe, expect, test } from 'bun:test'
import type { Config } from 'payload'
import { accessSuite } from '../../src/plugin/runtime/create-runtime'

describe('HTTP bootstrap removal', () => {
  test('does not register unauthenticated Super Admin bootstrap endpoints', () => {
    const config = accessSuite({ secret: 's'.repeat(32) })({} as Config)
    if (config instanceof Promise) throw new Error('expected sync plugin')
    const endpoints = config.endpoints ?? []
    // Initial Super Admin setup remains an explicit trusted operation.
    expect(
      endpoints
        .filter(({ path }) => /bootstrap|super-admin/i.test(String(path)))
        .map(({ path }) => path)
    ).toEqual([])
  })
})
