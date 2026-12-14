import { describe, expect, test } from 'bun:test'
import type { Field } from 'payload'
import { BA_ADMIN_SESSION_CHANNEL } from '../../../better-auth/security/admin-session'
import { applyRbacFieldAccess } from '../access/apply-field-access'
import { createRolesCollection } from './roles.collection'

/**
 * Regression: a named group whose only child is a UI field produces an empty
 * GraphQL object type, which fails schema generation for the whole API.
 */
function namedGroupsWithoutDataFields(fields: Field[], path = ''): string[] {
  const offenders: string[] = []
  const walk = (list: Field[], prefix: string) => {
    for (const f of list) {
      const anyF = f as {
        type?: string
        name?: string
        fields?: Field[]
        tabs?: Array<{ fields: Field[]; name?: string }>
      }
      if (anyF.type === 'group' && anyF.name && anyF.fields) {
        const hasData = anyF.fields.some((c) => (c as { type?: string }).type !== 'ui')
        if (!hasData) offenders.push(`${prefix}${anyF.name}`)
      }
      if (anyF.fields && anyF.type !== 'group') walk(anyF.fields, prefix)
      if (anyF.tabs) for (const t of anyF.tabs) walk(t.fields, prefix)
      if (anyF.type === 'group' && anyF.fields) walk(anyF.fields, `${prefix}${anyF.name ?? ''}.`)
    }
  }
  walk(fields, path)
  return offenders
}

type ReadableField = Field & {
  access?: { read?: (ctx: never) => boolean | Promise<boolean> }
}

function findField(fields: Field[], name: string): ReadableField | undefined {
  for (const raw of fields) {
    const field = raw as ReadableField & {
      name?: string
      fields?: Field[]
      tabs?: Array<{ fields: Field[] }>
    }
    if (field.name === name) return field
    const nested = findField(field.fields ?? [], name)
    if (nested) return nested
    for (const tab of field.tabs ?? []) {
      const tabField = findField(tab.fields, name)
      if (tabField) return tabField
    }
  }
  return undefined
}

describe('roles collection GraphQL-safe layout', () => {
  test('no named group contains only UI fields', () => {
    const roles = createRolesCollection()
    expect(namedGroupsWithoutDataFields(roles.fields as Field[])).toEqual([])
  })

  test('the users-count field keeps its role-assignment action', () => {
    const roles = createRolesCollection()
    const users = findField(roles.fields as Field[], 'users')
    expect(users).toMatchObject({
      type: 'number',
      admin: {
        components: { Field: '@klnap/payload-access-suite/client#RoleUsersList' },
        readOnly: true,
      },
    })
  })

  test('role permission reads stay within the caller ceiling', async () => {
    const fields = applyRbacFieldAccess({
      fields: createRolesCollection().fields,
      kind: 'collections',
      slug: 'roles',
      packageOwned: true,
      usersSlug: 'users',
    }) as Field[]
    const read = findField(fields, 'permissions')?.access?.read
    expect(read).toBeDefined()

    const caller = {
      id: 'junior',
      isActive: true,
      authChannel: BA_ADMIN_SESSION_CHANNEL,
      roles: [
        {
          permissions: {
            collections: {
              roles: { read: true },
              posts: { read: true },
            },
          },
        },
      ],
    }
    const readFor = (user: typeof caller, doc: Record<string, unknown>) =>
      read!({ req: { user, payload: {} }, id: doc.id, doc } as never)

    expect(
      await readFor(caller, {
        id: 'peer',
        name: 'Peer',
        permissions: { collections: { posts: { read: true } } },
      })
    ).toBe(true)
    expect(
      await readFor(caller, {
        id: 'senior',
        name: 'Senior',
        permissions: { collections: { users: { delete: true } } },
      })
    ).toBe(false)
    expect(
      await readFor(caller, {
        id: 'root-role',
        name: 'Super Admin',
        pasSystemRole: 'super-admin',
        permissions: { collections: { users: { delete: true } } },
      })
    ).toBe(true)
    expect(
      await readFor(
        {
          id: 'super-admin',
          isActive: true,
          authChannel: BA_ADMIN_SESSION_CHANNEL,
          roles: [{ pasSystemRole: 'super-admin' }],
        } as never,
        {
          id: 'root-role',
          name: 'Super Admin',
          pasSystemRole: 'super-admin',
          permissions: { collections: { users: { delete: true } } },
        }
      )
    ).toBe(true)
  })
})
