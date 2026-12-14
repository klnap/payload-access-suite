import { describe, expect, test } from 'bun:test'
import { BA_ADMIN_SESSION_CHANNEL } from '../../../better-auth/security/admin-session'
import { createRolesCollection } from '../collections/roles.collection'
import {
  assertRoleEditable,
  assertRolePermissionsWithinCeiling,
  assertRolesAssignable,
  filterRolesWithinCeiling,
  INVITE_ROLE_BEYOND_CEILING,
  INVITE_SYSTEM_ROLE,
  ROLE_CREATE_PERMS_BEYOND_CEILING,
  ROLE_OUTSIDE_CEILING,
  ROLE_PERMS_BEYOND_CEILING,
  resolveCallerCeiling,
  roleIdsOutsideCallerCeiling,
  roleWithinCallerCeiling,
} from './ceiling'

const editorCeiling = {
  collections: {
    projects: { read: true, update: true },
    'contact-forms': { read: true },
  },
  globals: { 'home-page': { read: true } },
  register: { 'scheduled-events': { read: true } },
}

const editor = {
  isActive: true,
  authChannel: BA_ADMIN_SESSION_CHANNEL,
  roles: [{ name: 'Editor', permissions: editorCeiling }],
}

const root = {
  isActive: true,
  authChannel: BA_ADMIN_SESSION_CHANNEL,
  roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }],
}

const roleManager = {
  ...editor,
  roles: [
    {
      name: 'Editor',
      permissions: {
        ...editorCeiling,
        collections: { ...editorCeiling.collections, roles: { create: true, update: true } },
      },
    },
  ],
}

const roleEditorOnly = {
  id: 'role-editor',
  name: 'Editor',
  permissions: {
    collections: { projects: { read: true } },
  },
}

const roleHigher = {
  id: 'role-adminish',
  name: 'Almost Admin',
  permissions: {
    collections: {
      projects: { read: true, update: true, delete: true },
    },
  },
}

const roleSuperAdmin = {
  id: 'role-root',
  name: 'Super Admin',
  pasSystemRole: 'super-admin',
  permissions: {},
}

const roleEqual = {
  id: 'role-equal',
  name: 'Twin',
  permissions: editorCeiling,
}

describe('resolveCallerCeiling', () => {
  test('SuperAdmin → unrestricted role-management ceiling', () => {
    expect(resolveCallerCeiling(root)).toBe('super-admin')
  })

  test('editor → unioned permissions', () => {
    expect(resolveCallerCeiling(editor)).toEqual(editorCeiling)
  })

  test('no user / no roles → null', () => {
    expect(resolveCallerCeiling(null)).toBeNull()
    expect(resolveCallerCeiling({ roles: [] })).toBeNull()
  })
})

describe('roleWithinCallerCeiling / filterRolesWithinCeiling', () => {
  test('filters invite options to ⊆ caller', () => {
    const out = filterRolesWithinCeiling(
      [roleEditorOnly, roleHigher, roleSuperAdmin, roleEqual],
      editor
    )
    expect(out.map((r) => r.id)).toEqual(['role-editor', 'role-equal'])
  })

  test('SuperAdmin sees all non-SuperAdmin roles', () => {
    const out = filterRolesWithinCeiling([roleEditorOnly, roleHigher, roleSuperAdmin], root)
    expect(out.map((r) => r.id)).toEqual(['role-editor', 'role-adminish'])
  })

  test('SuperAdmin role never within ceiling', () => {
    expect(roleWithinCallerCeiling(roleSuperAdmin, 'super-admin')).toBe(false)
    expect(roleWithinCallerCeiling(roleSuperAdmin, editorCeiling)).toBe(false)
  })
})

describe('assertRolesAssignable (invite gate)', () => {
  test('allows subset roles for editor', () => {
    expect(() => assertRolesAssignable([roleEditorOnly, roleEqual], editor)).not.toThrow()
  })

  test('rejects higher role', () => {
    expect(() => assertRolesAssignable([roleHigher], editor)).toThrow(INVITE_ROLE_BEYOND_CEILING)
  })

  test('rejects SuperAdmin role for everyone including SuperAdmin caller', () => {
    expect(() => assertRolesAssignable([roleSuperAdmin], root)).toThrow(INVITE_SYSTEM_ROLE)
  })

  test('rejects SuperAdmin role for non-root', () => {
    expect(() => assertRolesAssignable([roleSuperAdmin], editor)).toThrow(INVITE_SYSTEM_ROLE)
  })
})

describe('assertRolePermissionsWithinCeiling (role save)', () => {
  test('create: subset ok', () => {
    expect(() =>
      assertRolePermissionsWithinCeiling(
        { collections: { projects: { read: true } } },
        editor,
        'create'
      )
    ).not.toThrow()
  })

  test('create: beyond → create message', () => {
    expect(() =>
      assertRolePermissionsWithinCeiling(
        { collections: { projects: { delete: true } } },
        editor,
        'create'
      )
    ).toThrow(ROLE_CREATE_PERMS_BEYOND_CEILING)
  })

  test('update: beyond → update message', () => {
    expect(() =>
      assertRolePermissionsWithinCeiling(
        {
          collections: {
            projects: { read: true },
            secrets: { read: true },
          },
        },
        editor,
        'update'
      )
    ).toThrow(ROLE_PERMS_BEYOND_CEILING)
  })

  test('root bypass', () => {
    expect(() =>
      assertRolePermissionsWithinCeiling(
        { collections: { anything: { delete: true } } },
        root,
        'create'
      )
    ).not.toThrow()
  })

  test('equal bag ok', () => {
    expect(() => assertRolePermissionsWithinCeiling(editorCeiling, editor, 'update')).not.toThrow()
  })

  test('assertRoleEditable: denies role above caller ceiling', () => {
    const senior = {
      name: 'Senior',
      permissions: {
        collections: {
          projects: { read: true, delete: true },
          secrets: { read: true },
        },
      },
    }
    expect(() => assertRoleEditable(senior, editor)).toThrow(ROLE_OUTSIDE_CEILING)
    expect(() =>
      assertRoleEditable({ name: 'Editor', permissions: editorCeiling }, editor)
    ).not.toThrow()
    expect(() => assertRoleEditable(senior, root)).not.toThrow()
  })

  test('roleIdsOutsideCallerCeiling lists SuperAdmin and higher bags', () => {
    const ids = roleIdsOutsideCallerCeiling(
      [
        { id: 'r1', name: 'Super Admin', pasSystemRole: 'super-admin', permissions: {} },
        {
          id: 'r2',
          name: 'Senior',
          permissions: { collections: { projects: { delete: true } } },
        },
        { id: 'r3', name: 'Editor', permissions: editorCeiling },
      ],
      editorCeiling
    )
    expect(ids.sort()).toEqual(['r1', 'r2'])
  })
})

describe('Roles beforeChange hook wiring', () => {
  const col = createRolesCollection()
  const hook = col.hooks?.beforeChange?.[0]
  if (!hook || typeof hook !== 'function') {
    throw new Error('expected Roles beforeChange hook')
  }

  const run = (args: {
    data: Record<string, unknown>
    operation: 'create' | 'update'
    originalDoc?: Record<string, unknown>
    user?: unknown
    context?: Record<string, unknown>
  }) =>
    hook({
      data: args.data,
      operation: args.operation,
      originalDoc: args.originalDoc,
      req: { user: args.user, context: args.context, t: () => 'Protected system role' } as never,
    } as never)

  test('create rejects perms beyond editor', async () => {
    await expect(
      run({
        operation: 'create',
        user: roleManager,
        data: {
          name: 'Escalated',
          permissions: {
            collections: { projects: { delete: true } },
          },
        },
      })
    ).rejects.toThrow(ROLE_CREATE_PERMS_BEYOND_CEILING)
  })

  test('create allows subset for editor', async () => {
    const out = (await run({
      operation: 'create',
      user: roleManager,
      data: {
        name: 'Ok',
        permissions: { collections: { projects: { read: true } } },
      },
    })) as { name?: string }
    expect(out.name).toBe('Ok')
  })

  test('create blocks reserved SuperAdmin name outside BOOTSTRAP', async () => {
    await expect(
      run({
        operation: 'create',
        user: root,
        data: { name: 'Super Admin', pasSystemRole: 'super-admin', permissions: {} },
      })
    ).rejects.toThrow('Protected system role')
  })

  test('update rejects escalate', async () => {
    await expect(
      run({
        operation: 'update',
        user: roleManager,
        originalDoc: { name: 'Editor' },
        data: {
          name: 'Editor',
          permissions: {
            collections: { projects: { read: true, publish: true } },
          },
        },
      })
    ).rejects.toThrow(ROLE_PERMS_BEYOND_CEILING)
  })

  test('refuses updates to the protected system role', async () => {
    await expect(
      run({
        operation: 'update',
        user: root,
        originalDoc: { name: 'Super Admin', pasSystemRole: 'super-admin' },
        data: { name: 'Hacked', permissions: {} },
      })
    ).rejects.toThrow('Protected system role')
  })

  test('update blocks renaming a role to SuperAdmin', async () => {
    await expect(
      run({
        operation: 'update',
        user: root,
        originalDoc: { name: 'Editor' },
        data: { name: 'Super Admin', pasSystemRole: 'super-admin', permissions: {} },
      })
    ).rejects.toThrow('Protected system role')
  })
})
