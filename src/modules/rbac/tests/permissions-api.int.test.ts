import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { getAccessSuite } from '@klnap/payload-access-suite'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'

const human = (roles: unknown[], extra: Record<string, unknown> = {}) => ({
  type: 'human',
  isActive: true,
  authChannel: 'ba-admin-session',
  roles,
  ...extra,
})
const role = (permissions: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  id: 'r',
  name: 'Editor',
  permissions,
  ...extra,
})

describe.skipIf(!intDatabaseConfigured)('api.permissions (postgres runtime)', () => {
  let handle: RbacIntHandle
  beforeAll(async () => {
    handle = await createRbacIntPayload()
  })
  afterAll(async () => {
    await handle?.destroy()
  })

  it('exposes exactly isSuperAdmin, canAccessAdmin and can, frozen', () => {
    const { permissions } = getAccessSuite(handle.payload)
    expect(Object.isFrozen(permissions)).toBe(true)
    expect(Object.keys(permissions).sort()).toEqual(['can', 'canAccessAdmin', 'isSuperAdmin'])
  })

  it('is synchronous and reads the supplied principal only', () => {
    const { permissions } = getAccessSuite(handle.payload)
    const queried: string[] = []
    const restore = (['find', 'findByID', 'count'] as const).map((name) => {
      const original = handle.payload[name]
      ;(handle.payload as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
        queried.push(name)
        return (original as (...a: unknown[]) => unknown).apply(handle.payload, args)
      }
      return () => {
        ;(handle.payload as unknown as Record<string, unknown>)[name] = original
      }
    })
    try {
      const editor = human([
        role({
          collections: { articles: { read: true, update: true } },
          globals: { 'site-settings': { read: true } },
        }),
      ])
      const results = [
        permissions.can(editor, { articles: { read: true, update: ['title'] } }),
        permissions.can(editor, { 'site-settings': { read: true } }),
        permissions.canAccessAdmin(editor),
      ]
      expect(results).toEqual([true, true, true])
      for (const value of results) expect(value).not.toBeInstanceOf(Promise)
    } finally {
      for (const undo of restore) undo()
    }
    expect(queried).toEqual([])
  })

  it('resolves identifiers against the real catalog and fails closed otherwise', () => {
    const { permissions } = getAccessSuite(handle.payload)
    const flagged = human([{ pasSystemRole: 'super-admin' }])
    expect(permissions.can(flagged, { articles: { delete: true } })).toBe(true)
    expect(permissions.can(flagged, { nonexistent: { read: true } })).toBe(false)
    expect(permissions.can(flagged, { articles: { frobnicate: true } })).toBe(false)
    expect(permissions.can(flagged, {})).toBe(false)
    expect(permissions.can(flagged, { articles: { update: ['nope'] } })).toBe(false)
  })

  it('keeps grant semantics: explicit true only, union across roles, no implicit authority', () => {
    const { permissions } = getAccessSuite(handle.payload)
    const user = human([
      role({ collections: { articles: { read: true } } }),
      role({ collections: { articles: { update: true }, pages: { read: 'yes' } } }),
    ])
    expect(permissions.can(user, { articles: { read: true, update: true } })).toBe(true)
    expect(permissions.can(user, { articles: { delete: true } })).toBe(false)
    expect(permissions.can(user, { pages: { read: true } })).toBe(false)
    expect(permissions.can(human(['role-1']), { articles: { read: true } })).toBe(false)
  })

  it('does not widen SuperAdmin-like machine principals', () => {
    const { permissions } = getAccessSuite(handle.payload)
    const token = {
      collection: 'api-tokens',
      isActive: true,
      accessSuiteApiTokenPrincipal: true,
      roles: [{ pasSystemRole: 'super-admin' }],
      permissions: { collections: { articles: { read: true, delete: 'true' } } },
    }
    expect(permissions.isSuperAdmin(token)).toBe(false)
    expect(permissions.can(token, { articles: { read: true } })).toBe(true)
    expect(permissions.can(token, { articles: { delete: true } })).toBe(false)
    expect(permissions.canAccessAdmin(token)).toBe(false)
  })
})
