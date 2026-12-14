import { describe, expect, test } from 'bun:test'
import { canCallerAccessTargetUser } from './can-read-target-user'

const editorPerms = {
  collections: { posts: { read: true } },
  globals: {},
  register: {},
}

const elevatedPerms = {
  collections: { posts: { read: true, update: true, delete: true } },
  globals: {},
  register: {},
}

describe('canCallerAccessTargetUser', () => {
  test('self always allowed', () => {
    const user = { id: '1', roles: [{ permissions: editorPerms }] }
    expect(canCallerAccessTargetUser(user, user)).toBe(true)
  })

  test('SuperAdmin caller can access non-SuperAdmin target', () => {
    const root = { id: 'r', roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }] }
    const editor = { id: 'e', roles: [{ permissions: editorPerms }] }
    expect(canCallerAccessTargetUser(root, editor)).toBe(true)
  })

  test('non-SuperAdmin cannot access root target', () => {
    const root = { id: 'r', roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }] }
    const editor = { id: 'e', roles: [{ permissions: editorPerms }] }
    expect(canCallerAccessTargetUser(editor, root)).toBe(false)
  })

  test('editor cannot access higher-permission target', () => {
    const editor = { id: 'e', roles: [{ permissions: editorPerms }] }
    const elevated = { id: 'a', roles: [{ permissions: elevatedPerms }] }
    expect(canCallerAccessTargetUser(editor, elevated)).toBe(false)
  })

  test('elevated caller can access editor target', () => {
    const editor = { id: 'e', roles: [{ permissions: editorPerms }] }
    const elevated = { id: 'a', roles: [{ permissions: elevatedPerms }] }
    expect(canCallerAccessTargetUser(elevated, editor)).toBe(true)
  })
})
