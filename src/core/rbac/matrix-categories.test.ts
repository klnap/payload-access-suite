import { describe, expect, test } from 'bun:test'
import { validateMatrixCategories } from './matrix-categories'

const known = { collections: ['projects'], globals: [], models: ['scheduled-events'] }

describe('validateMatrixCategories', () => {
  test('a built-in category may be listed to rename or reorder it', () => {
    expect(() =>
      validateMatrixCategories(
        [{ id: 'access', title: 'Access management' }, { id: 'resources' }],
        undefined,
        known
      )
    ).not.toThrow()
  })

  test('a custom category may be declared and used by an override', () => {
    expect(() =>
      validateMatrixCategories(
        [{ id: 'content', title: 'Content' }],
        { projects: { category: 'content' } },
        known
      )
    ).not.toThrow()
  })

  test('the same category listed twice is refused', () => {
    expect(() =>
      validateMatrixCategories([{ id: 'content' }, { id: 'content' }], undefined, known)
    ).toThrow('duplicate matrix category "content"')
    expect(() =>
      validateMatrixCategories([{ id: 'access' }, { id: 'access' }], undefined, known)
    ).toThrow('duplicate matrix category "access"')
  })

  test('an override names only a declared category', () => {
    expect(() =>
      validateMatrixCategories(undefined, { projects: { category: 'undeclared' } }, known)
    ).toThrow('is not a declared category')
  })
})
