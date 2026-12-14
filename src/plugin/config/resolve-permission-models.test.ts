import { describe, expect, test } from 'bun:test'
import type { Config } from 'payload'
import { resolveRbacRegisterConfig } from './resolve-permission-models'

describe('resolveRbacRegisterConfig', () => {
  const config = { collections: [{ slug: 'reports' }] } as Config
  test('normalizes configured models with categories', () => {
    const resolved = resolveRbacRegisterConfig(
      { permissions: { models: [{ id: 'a', label: 'A', category: 'Other' }] } },
      config
    )
    expect(resolved.map((m) => m.id)).toEqual(['a'])
    expect(resolved[0]?.category).toBe('Other')
    expect(resolved[0]?.ops).toEqual(['read'])
  })
  test('evaluates dynamic models against host Payload config', () => {
    const resolved = resolveRbacRegisterConfig(
      {
        permissions: {
          models: ({ config: host }) =>
            host.collections?.some((c) => c.slug === 'reports')
              ? [{ id: 'reports-view', label: 'Reports' }]
              : [],
        },
      },
      config
    )
    expect(resolved.map((m) => m.id)).toEqual(['reports-view'])
  })
  test('additive extensions receive earlier configured model context', () => {
    const resolved = resolveRbacRegisterConfig(
      {
        permissions: {
          models: [{ id: 'base', label: 'Base' }],
          extensions: [({ models }) => [{ id: 'extension', label: models[0]?.id ?? 'Missing' }]],
        },
      },
      config
    )
    expect(resolved.map((m) => m.id)).toEqual(['base', 'extension'])
    expect(resolved[1]?.label).toBe('base')
  })
  test('rejects duplicate ids across model and extension sources', () => {
    expect(() =>
      resolveRbacRegisterConfig(
        {
          permissions: {
            models: [{ id: 'dup', label: '1' }],
            extensions: [() => [{ id: 'dup', label: '2' }]],
          },
        },
        config
      )
    ).toThrow(/duplicate/)
  })
})
