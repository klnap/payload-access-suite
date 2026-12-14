import { describe, expect, test } from 'bun:test'
import type { Config } from 'payload'
import { definePermissionModel } from '../core/rbac/register-model'
import { accessSuite } from './runtime/create-runtime'

const SECRET = 's'.repeat(32)

function configure(
  config: Partial<Config>,
  models: ReturnType<typeof definePermissionModel>[] = []
) {
  const plugin = accessSuite({ secret: SECRET, permissions: { models } })
  return plugin({
    collections: [{ slug: 'users', fields: [] }, ...(config.collections ?? [])],
    globals: config.globals ?? [],
    admin: { user: 'users' },
  } as Config)
}

describe('permission resource identifiers are unique across kinds', () => {
  test('a collection slug and a global slug cannot be the same', () => {
    expect(() =>
      configure({
        collections: [{ slug: 'site', fields: [] }],
        globals: [{ slug: 'site', fields: [] }],
      })
    ).toThrow(
      /permission resource "site" is claimed by both a (collection and a global|global and a collection)/
    )
  })

  test('a permission model id cannot reuse a collection slug', () => {
    expect(() =>
      configure({ collections: [{ slug: 'reports', fields: [] }] }, [
        definePermissionModel({ id: 'reports', label: 'Reports' }),
      ])
    ).toThrow(/permission resource "reports" is claimed by both a collection and a model/)
  })

  test('a permission model id cannot reuse a global slug', () => {
    expect(() =>
      configure({ globals: [{ slug: 'reports', fields: [] }] }, [
        definePermissionModel({ id: 'reports', label: 'Reports' }),
      ])
    ).toThrow(/permission resource "reports" is claimed by both a global and a model/)
  })

  test('the diagnostic says how to resolve it', () => {
    expect(() =>
      configure({
        collections: [{ slug: 'site', fields: [] }],
        globals: [{ slug: 'site', fields: [] }],
      })
    ).toThrow(/must be unique across kinds.*rename one of them/s)
  })

  test('distinct identifiers configure normally', () => {
    expect(() =>
      configure(
        {
          collections: [{ slug: 'posts', fields: [] }],
          globals: [{ slug: 'settings', fields: [] }],
        },
        [definePermissionModel({ id: 'reports', label: 'Reports' })]
      )
    ).not.toThrow()
  })
})
