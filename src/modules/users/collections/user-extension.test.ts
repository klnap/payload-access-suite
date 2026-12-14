import { describe, expect, test } from 'bun:test'
import type { CollectionConfig, Field, Payload } from 'payload'
import { buildPermissionCatalog } from '../../../core/rbac/permission-catalog'
import { applicationUserData, deniedUserDataFields } from '../services/application-user-data'
import {
  applicationFieldNames,
  managedUserFieldNames,
  topLevelFieldNames,
} from './patch/compose-fields'
import { guardReferencedBlocks } from './patch/dry-run'
import { patchOwnedUsersCollection } from './patch-owned-users-collection'

const noopAuth = () => ({})
const context = {
  usersSlug: 'users',
  loginFlags: { emailAndPassword: true, loginOtp: false },
  getAuth: noopAuth,
} as never

const hostComponent = { Field: 'host#JobTitleField' }
const jobTitleHook = () => 'x'
const validateJobTitle = () => true
const hostFields: Field[] = [
  {
    name: 'jobTitle',
    type: 'text',
    label: 'Job title',
    required: true,
    defaultValue: 'Editor',
    validate: validateJobTitle,
    hooks: { beforeChange: [jobTitleHook] },
    access: { read: () => true },
    admin: { components: hostComponent, description: 'Shown on the team page' },
  },
  { name: 'department', type: 'select', options: ['sales', 'support'] },
  { name: 'address', type: 'group', fields: [{ name: 'city', type: 'text' }] },
  { name: 'links', type: 'array', fields: [{ name: 'url', type: 'text' }] },
  { name: 'manager', type: 'relationship', relationTo: 'users' },
  { name: 'photo', type: 'upload', relationTo: 'media' },
  { name: 'secret', type: 'text', admin: { hidden: true, condition: () => false } },
  { name: 'pinned', type: 'text', admin: { position: 'sidebar' } },
]

function patch(fields: Field[], extra: Partial<CollectionConfig> = {}) {
  return patchOwnedUsersCollection({ slug: 'users', fields, ...extra }, context)
}

function find(fields: Field[] | undefined, name: string): Field | undefined {
  for (const f of fields ?? []) {
    if ('name' in f && f.name === name) return f
    if (f.type === 'tabs') {
      for (const tab of f.tabs) {
        const hit = find(tab.fields, name)
        if (hit) return hit
      }
    }
  }
  return undefined
}

describe('identity fields', () => {
  test('firstName and lastName are supplied as required native text fields', () => {
    const users = patch([])
    for (const name of ['firstName', 'lastName']) {
      const field = find(users.fields, name) as Record<string, unknown>
      expect(field.type).toBe('text')
      expect(field.required).toBe(true)
      expect((field.admin as { hidden?: boolean }).hidden).toBe(true)
    }
    expect(find(users.fields, 'fullName')).toBeUndefined()
  })

  test('a compatible host definition keeps its customizations and is still required', () => {
    const validate = () => true
    const users = patch([
      {
        name: 'firstName',
        type: 'text',
        label: 'Given name',
        validate,
        access: { update: () => true },
      },
    ])
    const field = find(users.fields, 'firstName') as Record<string, unknown>
    expect(field.label).toBe('Given name')
    expect(field.validate).toBe(validate)
    expect(field.required).toBe(true)
    expect(topLevelFieldNames(users.fields ?? []).filter((n) => n === 'firstName')).toHaveLength(1)
  })

  test.each([
    ['not text', { name: 'lastName', type: 'number' }],
    ['hasMany', { name: 'lastName', type: 'text', hasMany: true }],
    ['virtual', { name: 'firstName', type: 'text', virtual: true }],
    ['localized', { name: 'firstName', type: 'text', localized: true }],
    ['optional', { name: 'firstName', type: 'text', required: false }],
  ])('rejects an incompatible host definition (%s) with an actionable message', (_label, field) => {
    expect(() => patch([field as Field])).toThrow(/managed by Access Suite and must/)
  })

  test('a host field named name is application data, never reinterpreted', () => {
    const users = patch([{ name: 'name', type: 'text' }])
    expect(find(users.fields, 'name')).toBeDefined()
    expect(find(users.fields, 'fullName')).toBeUndefined()
    expect(applicationFieldNames(users.fields ?? [], 'users')).toContain('name')
  })
})

describe('identity field validation', () => {
  const hook = (name: string, value: unknown) => {
    const field = find(patch([]).fields, name) as {
      hooks: { beforeValidate: Array<(args: { value: unknown }) => unknown> }
    }
    return field.hooks.beforeValidate[0]?.({ value })
  }

  test('valid names are normalized; blank names fall through to the native required error', () => {
    expect(hook('firstName', '  Zoe   Anne ')).toBe('Zoe Anne')
    expect(hook('lastName', '   ')).toBe('')
    expect(hook('lastName', undefined)).toBeUndefined()
  })

  test('an invalid name gets a specific error, never "required"', () => {
    for (const bad of ['Jane\u0000', '\u200B', 'x'.repeat(121), '--']) {
      let thrown: { data?: { errors?: Array<{ path: string; message: string }> } } | undefined
      try {
        hook('firstName', bad)
      } catch (error) {
        thrown = error as typeof thrown
      }
      expect(thrown?.data?.errors?.[0]).toMatchObject({ path: 'firstName' })
      expect(thrown?.data?.errors?.[0]?.message).toMatch(/must be a name of 1 to 120 characters/)
    }
  })
})

describe('host field preservation', () => {
  const users = patch(hostFields)

  test('application fields keep their definitions, hooks, components and access', () => {
    const job = find(users.fields, 'jobTitle') as Record<string, unknown>
    expect(job.required).toBe(true)
    expect(job.defaultValue).toBe('Editor')
    expect(job.validate).toBe(validateJobTitle)
    expect((job.hooks as { beforeChange: unknown[] }).beforeChange[0]).toBe(jobTitleHook)
    expect((job.admin as { components: unknown }).components).toBe(hostComponent)
    expect((job.admin as { description: string }).description).toBe('Shown on the team page')
    expect(find(users.fields, 'department')).toMatchObject({ type: 'select' })
    expect(find(users.fields, 'address')).toMatchObject({ type: 'group' })
    expect(find(users.fields, 'links')).toMatchObject({ type: 'array' })
    expect(find(users.fields, 'manager')).toMatchObject({ type: 'relationship' })
    expect(find(users.fields, 'photo')).toMatchObject({ type: 'upload' })
    const secret = find(users.fields, 'secret') as {
      admin: { hidden: boolean; condition: unknown }
    }
    expect(secret.admin.hidden).toBe(true)
    expect(typeof secret.admin.condition).toBe('function')
  })

  test('visible application fields render in the Account tab; sidebar fields stay in the sidebar', () => {
    const tabs = users.fields?.find((f) => f.type === 'tabs')
    if (tabs?.type !== 'tabs') throw new Error('tabs expected')
    const account = tabs.tabs[0]?.fields.map((f) => ('name' in f ? f.name : f.type)) ?? []
    expect(account).toEqual([
      'identity',
      'jobTitle',
      'department',
      'address',
      'links',
      'manager',
      'photo',
      'secret',
    ])
    expect(tabs.tabs).toHaveLength(3)
    const root = (users.fields ?? []).map((f) => ('name' in f ? f.name : f.type))
    expect(root).toContain('pinned')
    expect(root).not.toContain('jobTitle')
  })

  test('a host without application fields has a minimal Account tab', () => {
    const minimal = patch([])
    const tabs = minimal.fields?.find((f) => f.type === 'tabs')
    if (tabs?.type !== 'tabs') throw new Error('tabs expected')
    expect(tabs.tabs[0]?.fields.map((f) => ('name' in f ? f.name : f.type))).toEqual(['identity'])
    // The tab layout's own fields (Sessions, Security) are managed, so a minimal host has no application fields.
    expect(applicationFieldNames(minimal.fields ?? [], 'users')).toEqual([])
  })

  test('host configuration is not mutated and instances do not share state', () => {
    const snapshot = () =>
      JSON.stringify(hostFields, (_k, v) => (typeof v === 'function' ? 'fn' : v))
    const before = snapshot()
    const first = patch(hostFields)
    const second = patch(hostFields)
    expect(snapshot()).toBe(before)
    expect(hostFields).toHaveLength(8)
    const a = find(first.fields, 'jobTitle') as { validate: unknown }
    const b = find(second.fields, 'jobTitle') as { validate: unknown }
    expect(a).not.toBe(b)
    expect(a.validate).toBe(validateJobTitle)
    expect(b.validate).toBe(validateJobTitle)
    expect(hostFields[0]).not.toBe(a)
    expect(first.fields).not.toBe(second.fields)
  })

  test('works for a custom users collection slug', () => {
    const custom = patchOwnedUsersCollection({ slug: 'staff', fields: hostFields }, {
      ...(context as object),
      usersSlug: 'staff',
    } as never)
    expect(applicationFieldNames(custom.fields ?? [], 'staff')).toContain('jobTitle')
  })
})

describe('managed and reserved fields', () => {
  test.each([
    'roles',
    'isActive',
    'pasSessionGeneration',
    'provisioningStatus',
    'provisioningOperationId',
    'provisioningRequestHash',
    'emailVerified',
    'twoFactorEnabled',
    'firstName',
    'lastName',
    'email',
    'hash',
    'salt',
    'loginAttempts',
    'lockUntil',
    'resetPasswordToken',
    'createdAt',
    'id',
  ])('%s is managed, never application data', (name) => {
    expect(managedUserFieldNames('users').has(name)).toBe(true)
  })

  test('the managed set is derived from the composition plus Payload auth fields, and nothing else', () => {
    const names = managedUserFieldNames('users')
    for (const derived of [
      'roles',
      'isActive',
      'firstName',
      'provisioningStatus',
      'userSessions',
      'sendPasswordReset',
    ]) {
      expect(names.has(derived), derived).toBe(true)
    }
    for (const free of [
      'jobTitle',
      'department',
      'phone',
      'name',
      'fullName',
      'avatarUrl',
      'version',
      'expiresAt',
    ]) {
      expect(names.has(free), free).toBe(false)
    }
  })

  test.each([
    'provisioningStatus',
    'provisioningOperationId',
    'provisioningRequestHash',
    'emailVerified',
    'twoFactorEnabled',
    'roleLabels',
    'identity',
  ])('a host definition of the system field %s is rejected', (name) => {
    expect(() => patch([{ name, type: 'text' }])).toThrow(`users field "${name}" is reserved`)
  })
})

describe('applicationUserData', () => {
  const users = patch(hostFields)
  const payload = {
    collections: { users: { config: { fields: users.fields } } },
  } as unknown as Payload
  const data = (value: unknown) => applicationUserData(payload, 'users', value)

  test('accepts application fields, including nested values, and returns a clean copy', () => {
    const input = { jobTitle: 'Manager', address: { city: 'Oslo' }, links: [{ url: 'x' }] }
    const out = data(input)
    expect(out).toEqual(input)
    expect(out).not.toBe(input)
    expect(data(undefined)).toEqual({})
    expect(data({})).toEqual({})
  })

  test.each([
    'roles',
    'isActive',
    'pasSessionGeneration',
    'provisioningStatus',
    'emailVerified',
    'email',
    'firstName',
    'lastName',
    'hash',
    'id',
    'createdAt',
  ])('rejects the managed field %s instead of ignoring it', (name) => {
    expect(() => data({ jobTitle: 'x', [name]: 'x' })).toThrow(`"${name}" is managed`)
  })

  test('rejects unknown, dotted, virtual and ui keys', () => {
    expect(() => data({ unknown: 1 })).toThrow('not a stored application field')
    expect(() => data({ 'address.city': 'x' })).toThrow('not a stored application field')
    expect(() => data({ identity: 'x' })).toThrow('managed')
    expect(() => data({ avatar: 'x' })).toThrow('managed')
  })

  test('rejects prototype-related keys and non-plain input', () => {
    expect(() => data(JSON.parse('{"__proto__": {"isAdmin": true}}'))).toThrow('managed')
    expect(() => data({ constructor: { prototype: {} } })).toThrow('managed')
    expect(() => data({ prototype: 1 })).toThrow('managed')
    for (const bad of [null, 'x', 1, [], [{ jobTitle: 'x' }], new Map(), new (class A {})()]) {
      expect(() => data(bad)).toThrow('plain object')
    }
    expect(() => data({ jobTitle: 'x', [Symbol('s')]: 1 })).toThrow('symbol')
    expect((Object.prototype as Record<string, unknown>).jobTitle).toBeUndefined()
  })

  test('an inherited field is not data', () => {
    const inherited = Object.create({ jobTitle: 'x' })
    expect(() => data(inherited)).toThrow('plain object')
    expect(data(Object.assign(Object.create(null), { jobTitle: 'x' }))).toEqual({ jobTitle: 'x' })
  })
})

describe('permission catalog integration', () => {
  const users = patch(hostFields)
  const catalog = buildPermissionCatalog({ collections: [users] })
  const fields = catalog.get('users')?.fields

  test('application fields, including nested paths, are grantable like any native field', () => {
    for (const path of [
      'jobTitle',
      'department',
      'address',
      'address.city',
      'links',
      'links.url',
    ]) {
      expect(fields?.get(path)?.has('update')).toBe(true)
    }
  })

  test('identity fields stay grantable as before; protected lifecycle fields are never offered', () => {
    expect(fields?.has('firstName')).toBe(true)
    expect(fields?.has('lastName')).toBe(true)
    for (const protectedField of [
      'roles',
      'isActive',
      'provisioningStatus',
      'pasSessionGeneration',
      'email',
    ]) {
      expect(fields?.has(protectedField)).toBe(false)
    }
  })

  test('a host with no application fields offers only the identity fields', () => {
    const minimal = buildPermissionCatalog({ collections: [patch([])] }).get('users')?.fields
    expect([...(minimal?.keys() ?? [])].sort()).toEqual(['firstName', 'lastName'])
  })
})

describe('deniedUserDataFields', () => {
  const deny = () => false
  const fields: Field[] = [
    { name: 'badge', type: 'text' },
    {
      name: 'profile',
      type: 'group',
      fields: [
        { name: 'nickname', type: 'text' },
        { name: 'secret', type: 'text', access: { create: deny } },
        {
          name: 'inner',
          type: 'group',
          fields: [{ name: 'deep', type: 'text', access: { create: deny } }],
        },
      ],
    },
    {
      name: 'links',
      type: 'array',
      fields: [
        { name: 'url', type: 'text' },
        { name: 'internalNote', type: 'text', access: { create: deny } },
      ],
    },
    { name: 'sections', type: 'blocks', blockReferences: ['note'], blocks: [] },
    { name: 'locked', type: 'text', access: { create: deny } },
  ]
  const req = {
    user: {},
    payload: {
      collections: { users: { config: { fields } } },
      config: {
        blocks: [
          {
            slug: 'note',
            fields: [
              { name: 'text', type: 'text' },
              { name: 'private', type: 'text', access: { create: deny } },
            ],
          },
        ],
      },
    },
  } as never
  const denied = (data: Record<string, unknown>) => deniedUserDataFields(req, 'users', data)

  test('allows what native access allows, at every depth', async () => {
    expect(
      await denied({
        badge: 'B',
        profile: { nickname: 'n', inner: {} },
        links: [{ url: 'x' }],
        sections: [{ blockType: 'note', text: 't' }],
      })
    ).toEqual([])
  })

  test('denies top-level, group, nested group, array row and block fields by path', async () => {
    expect(await denied({ locked: 'x' })).toEqual(['locked'])
    expect(await denied({ profile: { secret: 'LEAK' } })).toEqual(['profile.secret'])
    expect(await denied({ profile: { inner: { deep: 'LEAK' } } })).toEqual(['profile.inner.deep'])
    expect(await denied({ links: [{ url: 'ok' }, { url: 'x', internalNote: 'LEAK' }] })).toEqual([
      'links.1.internalNote',
    ])
    expect(await denied({ sections: [{ blockType: 'note', private: 'LEAK' }] })).toEqual([
      'sections.0.private',
    ])
  })

  test('a denied parent is reported once and not descended into', async () => {
    expect(await denied({ locked: 'x', profile: { secret: 'a', nickname: 'ok' } })).toEqual([
      'profile.secret',
      'locked',
    ])
  })

  test('ignores rows that are not objects and unknown block types', async () => {
    expect(
      await denied({ links: ['x', null], sections: [{ blockType: 'missing', private: 'x' }] })
    ).toEqual([])
  })
})

describe('nested application data', () => {
  const deny = () => false
  const fields: Field[] = [
    {
      name: 'profile',
      type: 'group',
      fields: [
        { name: 'nickname', type: 'text' },
        {
          type: 'tabs',
          tabs: [
            {
              name: 'work',
              label: 'Work',
              fields: [{ name: 'desk', type: 'text', access: { create: deny } }],
            },
          ],
        },
      ],
    },
    { name: 'links', type: 'array', fields: [{ name: 'url', type: 'text' }] },
    {
      type: 'tabs',
      tabs: [
        {
          name: 'contact',
          label: 'Contact',
          fields: [
            { name: 'phone', type: 'text' },
            { name: 'pin', type: 'text', access: { create: deny } },
          ],
        },
        { label: 'Layout', fields: [{ name: 'flat', type: 'text' }] },
      ],
    },
  ]
  const payload = {
    collections: { users: { config: { fields } } },
    config: { blocks: [] },
  } as unknown as Payload
  const req = { user: {}, payload } as never

  test('named tabs are groups: accepted as data keys and walked for access at every depth', async () => {
    expect(applicationUserData(payload, 'users', { contact: { phone: '1' }, flat: 'x' })).toEqual({
      contact: { phone: '1' },
      flat: 'x',
    })
    expect(await deniedUserDataFields(req, 'users', { contact: { pin: 'LEAK' } })).toEqual([
      'contact.pin',
    ])
    expect(
      await deniedUserDataFields(req, 'users', { profile: { work: { desk: 'LEAK' } } })
    ).toEqual(['profile.work.desk'])
    expect(
      await deniedUserDataFields(req, 'users', { contact: { phone: '1' }, flat: 'x' })
    ).toEqual([])
  })

  test('prototype-related and unknown nested keys are refused at any depth', () => {
    const data = (value: unknown) => applicationUserData(payload, 'users', value)
    expect(() => data({ profile: JSON.parse('{"__proto__":{"note":"x"}}') })).toThrow(
      'profile.__proto__'
    )
    expect(() => data({ profile: { unknown: 1 } })).toThrow('profile.unknown')
    expect(() => data({ links: [{ url: 'x', extra: 1 }] })).toThrow('links.0.extra')
    expect(() => data({ links: [JSON.parse('{"url":"x","constructor":{}}')] })).toThrow(
      'links.0.constructor'
    )
    expect(() => data({ contact: { nope: 1 } })).toThrow('contact.nope')
    expect(data({ links: [{ id: 'row-1', url: 'x' }] })).toEqual({
      links: [{ id: 'row-1', url: 'x' }],
    })
  })
})

describe('named tabs and one-time reads', () => {
  const deny = () => false
  test('a named tab may not take the name of a managed field', () => {
    for (const name of ['roles', 'email', 'isActive', 'firstName', 'avatar', 'hash']) {
      expect(() =>
        patch([
          { type: 'tabs', tabs: [{ name, label: 'T', fields: [{ name: 'x', type: 'text' }] }] },
        ])
      ).toThrow(`named tab "${name}" collides`)
    }
    // Inside a row or an unnamed tab it is the same data scope, so the same rule applies.
    expect(() =>
      patch([
        {
          type: 'row',
          fields: [{ type: 'tabs', tabs: [{ name: 'roles', label: 'T', fields: [] }] }],
        } as Field,
      ])
    ).toThrow('named tab "roles" collides')
    expect(() =>
      patch([{ type: 'tabs', tabs: [{ name: 'contact', label: 'Contact', fields: [] }] }])
    ).not.toThrow()
  })

  test("a named tab's own access.create is enforced for HTTP data, with the tab as the denied path", async () => {
    const fields: Field[] = [
      {
        type: 'tabs',
        tabs: [
          {
            name: 'contact',
            label: 'C',
            access: { create: deny },
            fields: [{ name: 'phone', type: 'text' }],
          },
        ],
      },
      {
        name: 'profile',
        type: 'group',
        fields: [
          {
            type: 'tabs',
            tabs: [
              {
                name: 'work',
                label: 'W',
                access: { create: deny },
                fields: [{ name: 'desk', type: 'text' }],
              },
            ],
          },
        ],
      },
    ]
    const payload = {
      collections: { users: { config: { fields } } },
      config: { blocks: [] },
    } as unknown as Payload
    const req = { user: {}, payload } as never
    expect(await deniedUserDataFields(req, 'users', { contact: { phone: '1' } })).toEqual([
      'contact',
    ])
    expect(await deniedUserDataFields(req, 'users', { profile: { work: { desk: 'x' } } })).toEqual([
      'profile.work',
    ])
  })

  test('every value is read once and the checked copy is what is stored', () => {
    const fields: Field[] = [
      { name: 'profile', type: 'group', fields: [{ name: 'nick', type: 'text' }] },
      { name: 'links', type: 'array', fields: [{ name: 'url', type: 'text' }] },
      { name: 'badge', type: 'text' },
    ]
    const payload = {
      collections: { users: { config: { fields } } },
      config: { blocks: [] },
    } as unknown as Payload
    let reads = 0
    const data = {
      get profile() {
        reads++
        return reads === 1 ? { nick: 'a' } : { nick: 'a', evil: 1 }
      },
      links: [
        {
          get url() {
            reads++
            return reads % 2 ? 'ok' : 'x'
          },
        },
      ],
      badge: 'B',
    }
    const out = applicationUserData(payload, 'users', data) as { profile: object }
    expect(out.profile).toEqual({ nick: 'a' })
    expect(reads).toBe(2)
    // The copy is detached from the input: later changes to the input do not reach the stored value.
    const input = { profile: { nick: 'a' } }
    const copy = applicationUserData(payload, 'users', input) as { profile: { nick: string } }
    input.profile.nick = 'changed'
    expect(copy.profile.nick).toBe('a')
  })
})

describe('final review regressions', () => {
  test('ordinary host field names are application data; only the managed and Payload names are reserved', () => {
    const users = patch([
      { name: 'version', type: 'text' },
      { name: 'expiresAt', type: 'date' },
      { name: 'users', type: 'text' },
      { name: 'userId', type: 'text' },
      { name: 'inviteLink', type: 'text' },
      { name: 'pinned', type: 'text', admin: { position: 'sidebar' } },
      { name: 'secretNote', type: 'text', virtual: true },
    ])
    const names = applicationFieldNames(users.fields ?? [], 'users')
    expect(names).toEqual(
      expect.arrayContaining(['version', 'expiresAt', 'users', 'userId', 'inviteLink', 'pinned'])
    )
    // Virtual and computed fields are not stored, so they are never offered or accepted.
    expect(names).not.toContain('secretNote')
    const payload = {
      collections: { users: { config: { fields: users.fields } } },
    } as unknown as Payload
    expect(applicationUserData(payload, 'users', { version: '2', pinned: 'p' })).toEqual({
      version: '2',
      pinned: 'p',
    })
    for (const reserved of ['collection', 'hash', 'salt', 'password', 'createdAt', 'id']) {
      expect(managedUserFieldNames('users').has(reserved), reserved).toBe(true)
    }
  })

  test('duplicate names and identity fields hidden in a tab or row are configuration errors', () => {
    expect(() =>
      patch([
        { name: 'profile', type: 'text' },
        { type: 'tabs', tabs: [{ name: 'profile', label: 'P', fields: [] }] },
      ])
    ).toThrow('"profile" is defined more than once')
    expect(() =>
      patch([
        { type: 'tabs', tabs: [{ label: 'A', fields: [{ name: 'firstName', type: 'text' }] }] },
      ])
    ).toThrow('must be defined at the top level')
  })

  test('non-plain nested values and nested symbol keys are refused, never passed through', () => {
    const fields: Field[] = [
      { name: 'profile', type: 'group', fields: [{ name: 'bio', type: 'text' }] },
      { name: 'links', type: 'array', fields: [{ name: 'url', type: 'text' }] },
    ]
    const payload = { collections: { users: { config: { fields } } } } as unknown as Payload
    const data = (value: unknown) => applicationUserData(payload, 'users', value)
    class Profile {
      bio = 'b'
      sneaky = 'x'
    }
    expect(() => data({ profile: new Profile() })).toThrow('"profile" must be a plain object')
    expect(() => data({ links: [new Profile()] })).toThrow('"links.0" must be a plain object')
    expect(() => data({ links: ['x'] })).toThrow('"links.0" must be a plain object')
    expect(() => data({ profile: { bio: 'b', [Symbol('s')]: 1 } })).toThrow(
      'must not use symbol keys'
    )
    expect(data({ profile: null, links: [] })).toEqual({ profile: null, links: [] })
  })

  test('inline block objects among blockReferences are guarded too', () => {
    const effects: string[] = []
    const hook = ({
      value,
      req,
    }: {
      value?: unknown
      req?: { context?: Record<string, unknown> }
    }) => {
      effects.push(req?.context?.pasDryRun ? 'trial' : 'real')
      return value
    }
    const inline = {
      slug: 'inline',
      fields: [{ name: 'i', type: 'text', hooks: { afterChange: [hook] } }] as Field[],
    }
    const users = patch([
      { name: 'content', type: 'blocks', blockReferences: [inline as never], blocks: [] },
    ])
    const field = find(users.fields, 'content') as {
      blockReferences: Array<{
        fields: Array<{ hooks: { afterChange: Array<(a: unknown) => unknown> } }>
      }>
    }
    const guarded = field.blockReferences[0]?.fields[0]?.hooks.afterChange[0]
    guarded?.({ value: 1, req: { context: { pasDryRun: true } } })
    guarded?.({ value: 1, req: { context: {} } })
    expect(effects).toEqual(['real'])
    expect(
      inline.fields[0] &&
        (inline.fields[0] as { hooks: { afterChange: unknown[] } }).hooks.afterChange[0]
    ).toBe(hook)
  })

  test('host after-write hooks inside referenced blocks skip the trial, without touching the host blocks', () => {
    const effects: string[] = []
    const afterChange = ({
      value,
      req,
    }: {
      value?: unknown
      req?: { context?: Record<string, unknown> }
    }) => {
      effects.push(req?.context?.pasDryRun ? 'trial' : 'real')
      return value
    }
    const block = {
      slug: 'note',
      fields: [{ name: 'text', type: 'text', hooks: { afterChange: [afterChange] } }] as Field[],
    }
    const unrelated = {
      slug: 'other',
      fields: [{ name: 'x', type: 'text', hooks: { afterChange: [afterChange] } }] as Field[],
    }
    const userFields: Field[] = [
      { name: 'sections', type: 'blocks', blockReferences: ['note'], blocks: [] },
    ]
    const guarded = guardReferencedBlocks([block, unrelated], userFields) ?? []
    const run = (fields: Field[], context: Record<string, unknown>) =>
      (
        fields[0] as { hooks: { afterChange: Array<(a: unknown) => unknown> } }
      ).hooks.afterChange[0]?.({ value: 1, req: { context } })
    run(guarded[0]?.fields ?? [], { pasDryRun: true })
    run(guarded[0]?.fields ?? [], {})
    expect(effects).toEqual(['real'])
    // Blocks the users collection does not reach, and the host's own block objects, are unchanged.
    expect(guarded[1]).toBe(unrelated)
    expect(guarded[0]).not.toBe(block)
    expect((block.fields[0] as { hooks: { afterChange: unknown[] } }).hooks.afterChange[0]).toBe(
      afterChange
    )
  })
})

describe('final verification regressions', () => {
  const fields: Field[] = [
    { name: 'nick', type: 'text' },
    { name: 'hasAPIKey', type: 'text' },
    {
      name: 'profile',
      type: 'group',
      fields: [
        { name: 'bio', type: 'text' },
        { name: 'calc', type: 'text', virtual: true },
        { name: 'hint', type: 'ui', admin: { components: { Field: 'x#Y' } } } as Field,
      ],
    },
  ]
  const payload = { collections: { users: { config: { fields } } } } as unknown as Payload
  const data = (value: unknown) => applicationUserData(payload, 'users', value)

  test('nested virtual and ui keys are refused like top-level ones', () => {
    expect(() => data({ profile: { calc: 'x' } })).toThrow(
      '"profile.calc" is not a stored application field'
    )
    expect(() => data({ profile: { hint: 'x' } })).toThrow(
      '"profile.hint" is not a stored application field'
    )
    expect(data({ profile: { bio: 'b' } })).toEqual({ profile: { bio: 'b' } })
  })

  test('non-enumerable own keys are refused at every depth, not dropped', () => {
    const top = { nick: 'n' }
    Object.defineProperty(top, 'roles', { value: ['x'], enumerable: false })
    expect(() => data(top)).toThrow('"roles" is not enumerable')
    const nested = { bio: 'b' }
    Object.defineProperty(nested, 'secret', { value: 1, enumerable: false })
    expect(() => data({ profile: nested })).toThrow('"profile.secret" is not enumerable')
  })

  test('a host field named like an auth field Payload does not inject here stays application data', () => {
    expect(managedUserFieldNames('users').has('hasAPIKey')).toBe(false)
    expect(data({ hasAPIKey: 'yes' })).toEqual({ hasAPIKey: 'yes' })
  })

  test('hidden keys in array and blocks rows are refused, not lost to the copy', () => {
    const rows: Field[] = [
      { name: 'items', type: 'array', fields: [{ name: 'label', type: 'text' }] },
      {
        name: 'sections',
        type: 'blocks',
        blocks: [{ slug: 'card', fields: [{ name: 'title', type: 'text' }] }],
      },
    ]
    const p = {
      collections: { users: { config: { fields: rows } } },
      config: { blocks: [] },
    } as unknown as Payload
    const hide = (row: object) =>
      Object.defineProperty(row, 'hid', { value: 'y', enumerable: false })
    expect(() => applicationUserData(p, 'users', { items: [hide({ label: 'a' })] })).toThrow(
      '"items.0.hid" is not enumerable'
    )
    expect(() =>
      applicationUserData(p, 'users', { sections: [hide({ blockType: 'card', title: 'a' })] })
    ).toThrow('"sections.0.hid" is not enumerable')
  })

  test('a value must be the container its field is: wrong kinds are refused, never skipped', () => {
    const p = { collections: { users: { config: { fields } } } } as unknown as Payload
    expect(() =>
      applicationUserData(p, 'users', { profile: Object.assign([], { calc: 'x' }) })
    ).toThrow('"profile" must be a plain object')
    expect(() => applicationUserData(p, 'users', { profile: 'x' })).toThrow(
      '"profile" must be a plain object'
    )
    const rows: Field[] = [
      { name: 'items', type: 'array', fields: [{ name: 'label', type: 'text' }] },
    ]
    const q = { collections: { users: { config: { fields: rows } } } } as unknown as Payload
    expect(() => applicationUserData(q, 'users', { items: { 0: { label: 'x' } } })).toThrow(
      '"items" must be an array'
    )
    expect(applicationUserData(q, 'users', { items: null })).toEqual({ items: null })
  })

  test('array containers hold only their rows; array rows do not take block keys', () => {
    const f: Field[] = [
      { name: 'links', type: 'array', fields: [{ name: 'url', type: 'text' }] },
      {
        name: 'sections',
        type: 'blocks',
        blocks: [{ slug: 'card', fields: [{ name: 'title', type: 'text' }] }],
      },
    ]
    const p = {
      collections: { users: { config: { fields: f } } },
      config: { blocks: [] },
    } as unknown as Payload
    const d = (value: unknown) => applicationUserData(p, 'users', value)
    const extra = Object.assign([{ url: 'a' }], { role: 'admin' })
    expect(() => d({ links: extra })).toThrow('"links" must be a plain array of rows')
    expect(() => d({ links: Object.assign([{ url: 'a' }], { [Symbol('s')]: 1 }) })).toThrow(
      'plain array of rows'
    )
    expect(() =>
      d({ links: Object.defineProperty([{ url: 'a' }], 'hid', { value: 1, enumerable: false }) })
    ).toThrow('plain array of rows')
    const sparse: unknown[] = []
    sparse[1] = { url: 'b' }
    expect(() => d({ links: sparse })).toThrow('plain array of rows')
    expect(() => d({ links: [{ url: 'u', blockType: 'card' }] })).toThrow('"links.0.blockType"')
    expect(
      d({
        links: [{ id: 'r1', url: 'u' }],
        sections: [{ id: 'b1', blockType: 'card', blockName: 'n', title: 't' }],
      })
    ).toEqual({
      links: [{ id: 'r1', url: 'u' }],
      sections: [{ id: 'b1', blockType: 'card', blockName: 'n', title: 't' }],
    })
  })

  test('rows are read once into a plain array: mutation, Proxy traps and subclasses cannot change what is stored', () => {
    const f: Field[] = [{ name: 'tags', type: 'array', fields: [{ name: 'label', type: 'text' }] }]
    const p = { collections: { users: { config: { fields: f } } } } as unknown as Payload
    const d = (value: unknown) =>
      applicationUserData(p, 'users', value) as { tags: Array<{ label: string }> }
    const arr: unknown[] = [
      {
        get label() {
          arr.length = 1
          return 'a'
        },
      },
      { label: 'b' },
    ]
    // A row that shrinks the array while it is being copied is refused, never stored sparse.
    expect(() => d({ tags: arr })).toThrow('plain array of rows')
    let calls = 0
    const proxy = new Proxy([{ label: 'a' }, { label: 'b' }], {
      has: (target, key) => (key === '1' ? calls++ % 2 === 0 : Reflect.has(target, key)),
    })
    // An inconsistent `has` trap cannot produce a hole: each index is checked and read once, together.
    const stored = d({ tags: proxy }).tags
    expect(stored).toEqual([{ label: 'a' }, { label: 'b' }])
    expect(Object.keys(stored)).toEqual(['0', '1'])
    class Rows extends Array {}
    const sub = Rows.from([{ label: 'a' }])
    expect(Object.getPrototypeOf(d({ tags: sub }).tags)).toBe(Array.prototype)
  })

  test('row ids and block names are scalars', () => {
    const f: Field[] = [{ name: 'links', type: 'array', fields: [{ name: 'url', type: 'text' }] }]
    const p = { collections: { users: { config: { fields: f } } } } as unknown as Payload
    expect(() => applicationUserData(p, 'users', { links: [{ id: { x: 1 }, url: 'u' }] })).toThrow(
      '"links.0.id" must be a string or number'
    )
    expect(applicationUserData(p, 'users', { links: [{ id: 7, url: 'u' }] })).toEqual({
      links: [{ id: 7, url: 'u' }],
    })
  })

  test('a row that grows the array while it is copied is refused; null row meta is accepted', () => {
    const f: Field[] = [
      { name: 'links', type: 'array', fields: [{ name: 'url', type: 'text' }] },
      {
        name: 'sections',
        type: 'blocks',
        blocks: [{ slug: 'card', fields: [{ name: 'title', type: 'text' }] }],
      },
    ]
    const p = {
      collections: { users: { config: { fields: f } } },
      config: { blocks: [] },
    } as unknown as Payload
    const grow: Array<{ url: string }> = [{ url: 'a' }, { url: 'b' }]
    Object.defineProperty(grow, 0, {
      get() {
        grow.push({ url: 'pushed' })
        return { url: 'a' }
      },
      enumerable: true,
      configurable: true,
    })
    expect(() => applicationUserData(p, 'users', { links: grow })).toThrow('plain array of rows')
    expect(
      applicationUserData(p, 'users', {
        sections: [{ blockType: 'card', blockName: null, title: 't' }],
      })
    ).toEqual({ sections: [{ blockType: 'card', blockName: null, title: 't' }] })
  })
})
