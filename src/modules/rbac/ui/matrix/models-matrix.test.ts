import { describe, expect, test } from 'bun:test'
import { visibleModels } from './models-matrix'

describe('visibleModels', () => {
  const entities = [
    { slug: 'projects', labels: { singular: 'Project' } },
    { slug: 'media', labels: { singular: 'Media' } },
    { slug: 'users', labels: { singular: 'User' } },
    { slug: 'roles', labels: { singular: 'Role' } },
    { slug: 'invitations', labels: { singular: 'Invitation' } },
    { slug: 'payload-locked-documents', labels: { singular: 'Payload Locked' } },
  ]

  test('content mode = CMS only (no auth, no payload-*)', () => {
    expect(visibleModels(entities, 'content').map((c) => c.slug)).toEqual(['projects', 'media'])
  })

  test('auth mode follows a custom admin.user slug instead of users', () => {
    const custom = [
      { slug: 'admins', labels: { singular: 'Admin' } },
      { slug: 'users', labels: { singular: 'User' } },
      { slug: 'roles', labels: { singular: 'Role' } },
    ]
    expect(visibleModels(custom, 'auth', 'admins').map((c) => c.slug)).toEqual(['admins', 'roles'])
    expect(visibleModels(custom, 'content', 'admins').map((c) => c.slug)).toEqual(['users'])
  })

  test('auth mode = users + roles + invitations', () => {
    expect(
      visibleModels(entities, 'auth')
        .map((c) => c.slug)
        .sort()
    ).toEqual(['invitations', 'roles', 'users'])
  })
})
