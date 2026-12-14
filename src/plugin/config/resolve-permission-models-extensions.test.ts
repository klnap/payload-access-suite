import { describe, expect, test } from 'bun:test'
import type { Config } from 'payload'
import { resolveRbacRegisterConfig } from './resolve-permission-models'

describe('permissions.extensions', () => {
  test('adds host extension models after configured models', () => {
    const resolved = resolveRbacRegisterConfig(
      {
        permissions: {
          extensions: [() => [{ id: 'from-host', label: 'From host glue', category: 'Pkg' }]],
        },
      },
      { collections: [] } as Config
    )
    expect(resolved).toEqual([
      expect.objectContaining({ id: 'from-host', category: 'Pkg', ops: ['read'] }),
    ])
  })
})
