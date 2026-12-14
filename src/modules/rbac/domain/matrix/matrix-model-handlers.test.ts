import { describe, expect, test } from 'bun:test'
import type { FieldOp, FieldPathEntry, PermissionsValue } from '../../../../core/permissions/shape'
import { canAccessPermissionModelField } from '../../access/can'
import { createModelMatrixHandlers, matrixSelectionState } from './matrix-model-handlers'

const entityOps = ['create', 'read', 'update', 'delete'] as const
const fieldOps: FieldOp[] = ['create', 'read', 'update']
const fields: FieldPathEntry[] = [
  { path: 'settings', label: 'Settings' },
  { path: 'settings.theme', label: 'Theme' },
]

function handlers(perms: PermissionsValue, patch: (next: PermissionsValue) => void) {
  return createModelMatrixHandlers({
    perms,
    patch,
    bucket: 'collections',
    slug: 'projects',
    row: perms.collections?.projects ?? {},
    entityOps,
    fieldOps,
    fields,
    can: () => true,
  })
}

describe('createModelMatrixHandlers', () => {
  test('selection state distinguishes empty, full, and partial selections', () => {
    expect(matrixSelectionState([])).toEqual({ checked: false, partial: false })
    expect(matrixSelectionState([true, true])).toEqual({ checked: true, partial: false })
    expect(matrixSelectionState([true, false])).toEqual({ checked: false, partial: true })
  })

  test('parent update changes keep nested field grants in sync', () => {
    const perms: PermissionsValue = {
      collections: {
        projects: {
          update: true,
          fields: {
            settings: { update: true },
            'settings.theme': { update: true },
          },
        },
      },
      globals: {},
      register: {},
    }
    let next = perms

    handlers(perms, (value) => (next = value)).setOp('update', false)
    expect(next.collections?.projects?.update).toBe(false)
    expect(next.collections?.projects?.fields?.settings?.update).toBe(false)
    expect(next.collections?.projects?.fields?.['settings.theme']?.update).toBe(false)

    handlers(next, (value) => (next = value)).setOp('update', true)
    expect(next.collections?.projects?.update).toBe(true)
    expect(next.collections?.projects?.fields?.settings?.update).toBe(true)
    expect(next.collections?.projects?.fields?.['settings.theme']?.update).toBe(true)
  })

  test('select all grants supported operations and deselects grantable field permissions', () => {
    const perms: PermissionsValue = { collections: {}, globals: {}, register: {} }
    let next = perms

    handlers(perms, (value) => (next = value)).setAll(true)
    expect(next.collections?.projects?.read).toBe(true)
    expect(next.collections?.projects?.fields?.settings?.read).toBe(true)

    handlers(next, (value) => (next = value)).setAll(false)
    expect(next.collections?.projects?.read).toBe(false)
    expect(next.collections?.projects?.fields?.settings?.read).toBe(false)
  })

  test('deselecting a nested field group clears its descendants', () => {
    const perms: PermissionsValue = {
      collections: {
        projects: {
          update: true,
          fields: {
            settings: { update: true },
            'settings.theme': { update: true },
          },
        },
      },
      globals: {},
      register: {},
    }
    let next = perms

    handlers(perms, (value) => (next = value)).setFieldAll('settings', false)
    expect(next.collections?.projects?.fields?.settings?.update).toBe(false)
    expect(next.collections?.projects?.fields?.['settings.theme']?.update).toBe(false)
  })

  test('selecting a field group selects every applicable descendant permission', () => {
    const perms: PermissionsValue = {
      collections: {
        projects: {
          create: true,
          read: true,
          update: true,
          fields: {},
        },
      },
      globals: {},
      register: {},
    }
    let next = perms

    handlers(perms, (value) => (next = value)).setFieldAll('settings', true)
    expect(next.collections?.projects?.fields?.settings).toEqual({
      create: true,
      read: true,
      update: true,
    })
    expect(next.collections?.projects?.fields?.['settings.theme']).toEqual({
      create: true,
      read: true,
      update: true,
    })
  })

  test('bulk deselection preserves permissions outside the caller ceiling', () => {
    const perms: PermissionsValue = {
      collections: {
        projects: {
          create: true,
          read: true,
          update: true,
          delete: true,
          fields: { settings: { create: true, read: true, update: true } },
        },
      },
      globals: {},
      register: {},
    }
    let next = perms
    const handlers = createModelMatrixHandlers({
      perms,
      patch: (value) => (next = value),
      bucket: 'collections',
      slug: 'projects',
      row: perms.collections?.projects ?? {},
      entityOps,
      fieldOps,
      fields,
      can: (op) => String(op) !== 'delete',
    })

    handlers.setAll(false)
    expect(next.collections?.projects?.delete).toBe(true)
    expect(next.collections?.projects?.read).toBe(false)
  })
})

describe('nested field grants: independence, cascade and server-side effect', () => {
  const deepFields: FieldPathEntry[] = [
    { path: 'settings', label: 'Settings' },
    { path: 'settings.theme', label: 'Theme' },
    { path: 'settings.theme.color', label: 'Color' },
    { path: 'settings.layout', label: 'Layout' },
  ]

  function deepHandlers(
    perms: PermissionsValue,
    patch: (next: PermissionsValue) => void,
    overrides: Partial<Parameters<typeof createModelMatrixHandlers>[0]> = {}
  ) {
    return createModelMatrixHandlers({
      perms,
      patch,
      bucket: 'collections',
      slug: 'projects',
      row: perms.collections?.projects ?? {},
      entityOps,
      fieldOps,
      fields: deepFields,
      can: () => true,
      ...overrides,
    })
  }

  test('selecting one nested field grants nothing on its parent or siblings', () => {
    const perms: PermissionsValue = {
      collections: { projects: { read: true, fields: {} } },
      globals: {},
      register: {},
    }
    let next = perms
    deepHandlers(perms, (value) => (next = value)).setField('settings.theme.color', 'update', true)

    expect(next.collections?.projects?.update).toBeUndefined()
    expect(next.collections?.projects?.fields?.settings?.update).toBeUndefined()
    expect(next.collections?.projects?.fields?.['settings.theme']?.update).toBeUndefined()
    expect(next.collections?.projects?.fields?.['settings.theme.color']?.update).toBe(true)
    expect(next.collections?.projects?.fields?.['settings.layout']?.update).toBeUndefined()
  })

  test('explicit parent removal clears the operation through every applicable descendant level', () => {
    const perms: PermissionsValue = {
      collections: {
        projects: {
          update: true,
          read: true,
          fields: {
            settings: { update: true, read: true },
            'settings.theme': { update: true, read: true },
            'settings.theme.color': { update: true, read: true },
            'settings.layout': { update: true, read: true },
          },
        },
      },
      globals: {},
      register: {},
    }
    let next = perms
    deepHandlers(perms, (value) => (next = value)).setOp('update', false)

    for (const path of ['settings', 'settings.theme', 'settings.theme.color', 'settings.layout']) {
      expect(next.collections?.projects?.fields?.[path]?.update).toBe(false)
      // Unrelated operation columns are never touched.
      expect(next.collections?.projects?.fields?.[path]?.read).toBe(true)
    }
    expect(next.collections?.projects?.read).toBe(true)
  })

  test('partially granted descendants produce an indeterminate parent selection', () => {
    const perms: PermissionsValue = {
      collections: { projects: { fields: {} } },
      globals: {},
      register: {},
    }
    let next = perms
    deepHandlers(perms, (value) => (next = value)).setField('settings.theme.color', 'update', true)

    const descendantUpdates = [
      'settings',
      'settings.theme',
      'settings.theme.color',
      'settings.layout',
    ].map((path) => next.collections?.projects?.fields?.[path]?.update === true)
    expect(matrixSelectionState(descendantUpdates)).toEqual({ checked: false, partial: true })
  })

  test('the ceiling blocks cascaded clears for operations the caller cannot manage', () => {
    const perms: PermissionsValue = {
      collections: {
        projects: {
          update: true,
          fields: {
            settings: { update: true },
            'settings.theme': { update: true },
          },
        },
      },
      globals: {},
      register: {},
    }
    let next = perms
    deepHandlers(perms, (value) => (next = value), {
      canField: (op) => op !== 'update',
    }).setOp('update', false)

    // The parent clears, but descendant grants the caller cannot manage are preserved.
    expect(next.collections?.projects?.update).toBe(false)
    expect(next.collections?.projects?.fields?.settings?.update).toBe(true)
    expect(next.collections?.projects?.fields?.['settings.theme']?.update).toBe(true)
  })

  test('an operation outside the ceiling is refused at the parent and changes nothing', () => {
    const perms: PermissionsValue = {
      collections: { projects: { update: true, fields: { settings: { update: true } } } },
      globals: {},
      register: {},
    }
    let patched = false
    deepHandlers(perms, () => (patched = true), { can: (op) => op !== 'update' }).setOp(
      'update',
      false
    )
    expect(patched).toBe(false)
  })

  test('effective register grants follow the stored parent and nested field rows', () => {
    const user = (register: PermissionsValue['register']) => ({
      id: 'editor-1',
      isActive: true,
      roles: [
        { id: 'role-1', name: 'Editor', permissions: { collections: {}, globals: {}, register } },
      ],
    })
    const start: PermissionsValue = {
      collections: {},
      globals: {},
      register: { reports: { read: true, update: true, fields: {} } },
    }
    let next = start
    const registerHandlers = (value: PermissionsValue) =>
      createModelMatrixHandlers({
        perms: value,
        patch: (v) => (next = v),
        bucket: 'register',
        slug: 'reports',
        row: value.register?.reports ?? {},
        entityOps,
        fieldOps,
        fields: deepFields,
        can: () => true,
      })

    registerHandlers(start).setField('settings.theme.color', 'update', true)
    expect(
      canAccessPermissionModelField(
        user(next.register) as never,
        'reports',
        'settings.theme.color',
        'update'
      )
    ).toBe(true)
    // A sibling is not granted by selecting one nested field.
    expect(
      canAccessPermissionModelField(
        user(next.register) as never,
        'reports',
        'settings.layout',
        'update'
      )
    ).toBe(false)

    const before = next
    registerHandlers(before).setOp('update', false)
    expect(
      canAccessPermissionModelField(
        user(next.register) as never,
        'reports',
        'settings.theme.color',
        'update'
      )
    ).toBe(false)
    expect(
      canAccessPermissionModelField(
        user(next.register) as never,
        'reports',
        'settings.theme.color',
        'read'
      )
    ).toBe(false)
  })
})
