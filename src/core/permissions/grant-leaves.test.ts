import { describe, expect, test } from 'bun:test'
import { findNonBooleanGrantLeaf, keepBooleanGrantLeaves } from './grant-leaves'

describe('findNonBooleanGrantLeaf', () => {
  test('boolean and absent leaves are valid', () => {
    expect(findNonBooleanGrantLeaf(null)).toBeNull()
    expect(findNonBooleanGrantLeaf(undefined)).toBeNull()
    expect(
      findNonBooleanGrantLeaf({
        collections: { users: { read: true, update: false, fields: { email: { read: true } } } },
        globals: { site: { read: true } },
        register: { r1: { read: true } },
      })
    ).toBeNull()
  })

  test('truthy strings are not grants and are reported with their path', () => {
    expect(findNonBooleanGrantLeaf({ collections: { users: { update: 'yes' } } })).toBe(
      'collections.users.update'
    )
  })

  test('numbers, objects and non-object entities are reported', () => {
    expect(findNonBooleanGrantLeaf({ collections: { users: { read: 1 } } })).toBe(
      'collections.users.read'
    )
    expect(findNonBooleanGrantLeaf({ collections: { users: 'all' } })).toBe('collections.users')
    expect(findNonBooleanGrantLeaf({ globals: 'x' })).toBe('globals')
    expect(findNonBooleanGrantLeaf('permissions')).toBe('(owner)')
  })

  test('field-level leaves are checked', () => {
    expect(
      findNonBooleanGrantLeaf({
        collections: { posts: { fields: { title: { update: 'true' } } } },
      })
    ).toBe('collections.posts.fields.title.update')
  })
})

describe('keepBooleanGrantLeaves', () => {
  test('drops every non-boolean leaf and keeps booleans', () => {
    const kept = keepBooleanGrantLeaves({
      collections: {
        users: { read: true, update: 'yes', fields: { email: { read: true, update: 1 } } },
        posts: 'all',
      },
      globals: { site: { read: false } },
    })
    expect(kept).toEqual({
      collections: { users: { read: true, fields: { email: { read: true } } } },
      globals: { site: { read: false } },
    })
  })

  test('result passes the validator', () => {
    const kept = keepBooleanGrantLeaves({ collections: { users: { update: 'yes' } } })
    expect(findNonBooleanGrantLeaf(kept)).toBeNull()
  })
})
