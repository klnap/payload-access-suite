import { describe, expect, test } from 'bun:test'
import { buildMatrixFieldCustom, matrixCustomFromFields, readMatrixProps } from './matrix-config'

const register = [{ slug: 'posts' }] as never
const categories = [{ id: 'content', title: 'Content' }] as never
const resourceOverrides = { posts: { label: 'Posts' } } as never

/** Builds the `permissions` field the way each collection stores it, then reads it back as the UI does. */
function roundTrip(input: Parameters<typeof buildMatrixFieldCustom>[0]) {
  const fields = [{ name: 'permissions', admin: { custom: buildMatrixFieldCustom(input) } }]
  return readMatrixProps(matrixCustomFromFields(fields))
}

describe('matrix configuration contract', () => {
  test('Roles and API Tokens yield the same shared matrix props', () => {
    const roles = roundTrip({ register, categories, resourceOverrides })
    const tokens = roundTrip({
      register,
      categories,
      resourceOverrides,
      excludedResources: [],
    })
    expect(roles.items).toEqual(tokens.items)
    expect(roles.categories).toEqual(tokens.categories)
    expect(roles.overrides).toEqual(tokens.overrides)
  })

  test('the only intentional difference is excludedResources, set by API Tokens', () => {
    const roles = buildMatrixFieldCustom({ register, categories, resourceOverrides })
    const tokens = buildMatrixFieldCustom({
      register,
      categories,
      resourceOverrides,
      excludedResources: ['access-users', 'access-roles'],
    })
    expect(roles).not.toHaveProperty('rbacExcludedResources')
    expect(tokens.rbacExcludedResources).toEqual(['access-users', 'access-roles'])
    const { rbacExcludedResources: _excluded, ...tokenShared } = tokens
    expect(tokenShared).toEqual(roles)
  })

  test('excluded resources are copied, not aliased', () => {
    const excluded = ['access-users']
    const out = buildMatrixFieldCustom({ excludedResources: excluded })
    excluded.push('x')
    expect(out.rbacExcludedResources).toEqual(['access-users'])
  })

  test('readMatrixProps applies safe defaults for missing or empty custom data', () => {
    expect(readMatrixProps(undefined)).toEqual({
      items: [],
      categories: [],
      overrides: {},
      excludedResources: [],
    })
    expect(readMatrixProps(null).excludedResources).toEqual([])
  })

  test('matrixCustomFromFields finds only the permissions field', () => {
    const custom = { rbacMatrixCategories: [] }
    expect(
      matrixCustomFromFields([{ name: 'name' }, { name: 'permissions', admin: { custom } }])
    ).toBe(custom)
    expect(matrixCustomFromFields([{ name: 'name' }])).toBeUndefined()
    expect(matrixCustomFromFields(undefined)).toBeUndefined()
  })
})
