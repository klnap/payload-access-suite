import { describe, expect, it } from 'bun:test'
import type { Field } from 'payload'
import { applyRbacFieldAccess } from './apply-field-access'
import { intersectAccess, wrapGlobalAccess, wrapModelAccess } from './can'

const anonymous = { req: { user: null, payload: {} } } as never

describe('native public access composition', () => {
  it('denies anonymous access when collection access is omitted', async () => {
    const access = wrapModelAccess({ collection: 'pages', op: 'read' })

    await expect(access(anonymous)).resolves.toBe(false)
  })

  it('preserves explicit anonymous collection and global access results', async () => {
    const where = { _status: { equals: 'published' } }
    const collection = wrapModelAccess({
      collection: 'pages',
      op: 'read',
      hostAccess: async () => where,
    })
    const global = wrapGlobalAccess({
      global: 'settings',
      op: 'read',
      hostAccess: () => true,
    })

    await expect(collection(anonymous)).resolves.toEqual(where)
    await expect(global(anonymous)).resolves.toBe(true)
  })

  it('keeps native field defaults after public model access succeeds', async () => {
    const [field] = applyRbacFieldAccess({
      fields: [{ name: 'title', type: 'text' } as Field],
      kind: 'collections',
      slug: 'pages',
      packageOwned: false,
    })!
    const read = field.access?.read

    await expect(read?.(anonymous)).resolves.toBe(true)
  })

  it('keeps explicit native field restrictions for anonymous callers', async () => {
    const [field] = applyRbacFieldAccess({
      fields: [
        {
          name: 'title',
          type: 'text',
          access: { read: () => false },
        } as Field,
      ],
      kind: 'collections',
      slug: 'pages',
      packageOwned: false,
    })!

    await expect(field.access?.read?.(anonymous)).resolves.toBe(false)
  })

  it('combines authenticated Access Suite grants with native document filters', () => {
    const where = { _status: { equals: 'published' } }

    expect(intersectAccess(true, where)).toEqual(where)
    expect(intersectAccess(false, where)).toBe(false)
  })
})
