import { describe, expect, test } from 'bun:test'
import type { CollectionConfig } from 'payload'
import { applyHostCollectionsAccess, applyOwnedPackageCollections } from './wrap-config-access'

describe('wrap-config-access', () => {
  test('applyOwnedPackageCollections places owned collections in the native Access group', () => {
    const owned = new Set(['invitations', 'roles', 'users'])
    const out = applyOwnedPackageCollections(
      [
        {
          slug: 'invitations',
          admin: { components: { Description: 'HostDescription' } },
          fields: [],
        },
        { slug: 'roles', admin: { components: { Description: 'HostDescription' } }, fields: [] },
        { slug: 'posts', fields: [] },
      ],
      owned,
      'users'
    )
    const inv = out.find((c) => c.slug === 'invitations')
    expect(inv?.admin?.components?.Description).toBe('HostDescription')
    expect(inv?.admin?.group).toBe('Access')
    expect(inv?.versions).toBe(false)
    const roles = out.find((c) => c.slug === 'roles')
    expect(roles?.admin?.components?.Description).toBe('HostDescription')
    expect(roles?.admin?.group).toBe('Access')
    const posts = out.find((c) => c.slug === 'posts')
    expect(posts?.admin?.components?.Description).toBeUndefined()
  })

  test('applyHostCollectionsAccess wraps non-owned collection fields', () => {
    const owned = new Set(['users'])
    const host: CollectionConfig = { slug: 'posts', fields: [{ name: 'title', type: 'text' }] }
    const out = applyHostCollectionsAccess([host], owned)
    const col = out[0]!
    expect(col.access?.read).toBeDefined()
    expect(col.fields?.[0]).toBeDefined()
  })
})
