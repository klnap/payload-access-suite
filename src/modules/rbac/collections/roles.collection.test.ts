import { describe, expect, test } from 'bun:test'
import { createRolesCollection } from './roles.collection'

function findField(
  fields: unknown[] | undefined,
  name: string
): Record<string, unknown> | undefined {
  for (const candidate of fields ?? []) {
    if (!candidate || typeof candidate !== 'object') continue
    const field = candidate as Record<string, unknown>
    if (field.name === name) return field
    if (Array.isArray(field.fields)) {
      const nested = findField(field.fields, name)
      if (nested) return nested
    }
    if (Array.isArray(field.tabs)) {
      for (const tab of field.tabs) {
        if (!tab || typeof tab !== 'object') continue
        const nested = findField((tab as { fields?: unknown[] }).fields, name)
        if (nested) return nested
      }
    }
  }
  return undefined
}

describe('Roles collection list columns', () => {
  test('defaultColumns + picker allowlist', () => {
    const roles = createRolesCollection()
    const name = findField(roles.fields, 'name')
    const users = findField(roles.fields, 'users')
    const description = findField(roles.fields, 'description')

    expect(roles.admin?.defaultColumns).toEqual(['name', 'users', 'createdAt', 'updatedAt'])
    expect(name?.admin ?? {}).not.toMatchObject({
      disableListColumn: true,
      disableListFilter: true,
    })
    expect(users?.admin ?? {}).not.toMatchObject({
      disableListColumn: true,
      disableListFilter: true,
    })
    expect(description?.type).toBe('textarea')
    expect(description?.admin).toMatchObject({
      disableListColumn: true,
      disableListFilter: true,
    })
  })

  test('register models are carried in the permissions field custom data', () => {
    const models = [
      { id: 'reports', label: 'Reports', path: '/reports', category: 'custom' },
    ] as never
    const permissions = findField(createRolesCollection(models).fields, 'permissions')
    const custom = (permissions?.admin as { custom?: Record<string, unknown> } | undefined)?.custom

    expect(custom?.rbacRegisterItems).toEqual(models)
  })

  test('registered models keep their order, and custom categories and overrides reach the matrix', () => {
    const models = [
      { id: 'reports', label: 'Reports', path: '/reports', category: 'custom' },
      { id: 'analytics', label: 'Analytics', path: '/analytics', category: 'custom' },
    ] as never
    const categories = [{ id: 'custom', title: 'Custom' }] as never
    const overrides = { reports: { category: 'custom', order: 2 } } as never
    const permissions = findField(
      createRolesCollection(models, categories, overrides).fields,
      'permissions'
    )
    const custom = (permissions?.admin as { custom?: Record<string, unknown> } | undefined)?.custom

    expect(custom?.rbacRegisterItems).toEqual(models)
    expect(custom?.rbacMatrixCategories).toEqual(categories)
    expect(custom?.rbacResourceOverrides).toEqual(overrides)
  })
})
