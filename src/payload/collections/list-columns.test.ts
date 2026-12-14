import { describe, expect, test } from 'bun:test'
import type { Field } from 'payload'
import { lockListColumns, withOwnedTimestamps } from './list-columns'

const field = (name: string, admin?: Record<string, unknown>) =>
  ({ name, type: 'text', ...(admin ? { admin } : {}) }) as Field & {
    name: string
    admin?: Record<string, unknown>
  }

describe('lockListColumns', () => {
  test('keeps allowlisted fields listable; locks the rest', () => {
    const result = lockListColumns(
      [field('email'), field('createdAt')],
      new Set(['email'])
    ) as Array<{
      name: string
      admin?: Record<string, unknown>
    }>

    expect(result[0]?.admin?.disableListColumn).toBeUndefined()
    expect(result[1]?.admin).toMatchObject({
      disableListColumn: true,
      disableListFilter: true,
    })
  })

  test('locks nested tab fields not on the allowlist', () => {
    const result = lockListColumns(
      [
        {
          type: 'tabs',
          tabs: [{ label: 'Details', fields: [field('email'), field('secret')] }],
        } as Field,
      ],
      new Set(['email'])
    ) as Array<{
      tabs: Array<{ fields: Array<{ name: string; admin?: Record<string, unknown> }> }>
    }>

    expect(result[0]?.tabs[0]?.fields[0]?.admin?.disableListColumn).toBeUndefined()
    expect(result[0]?.tabs[0]?.fields[1]?.admin).toMatchObject({
      disableListColumn: true,
      disableListFilter: true,
    })
  })

  test('preserves existing admin flags while adding lock', () => {
    const result = lockListColumns(
      [field('secret', { readOnly: true, description: 'private' })],
      new Set()
    ) as Array<{ admin?: Record<string, unknown> }>

    expect(result[0]?.admin).toMatchObject({
      readOnly: true,
      description: 'private',
      disableListColumn: true,
      disableListFilter: true,
    })
  })
})

describe('withOwnedTimestamps', () => {
  test('adds createdAt + updatedAt once', () => {
    const original = [field('email')]
    const result = withOwnedTimestamps(original)

    expect(result.map((item) => ('name' in item ? item.name : undefined))).toEqual([
      'email',
      'updatedAt',
      'createdAt',
    ])
    expect(withOwnedTimestamps(result)).toHaveLength(3)
    expect(original).toHaveLength(1)
  })

  test('adds deletedAt only when trash', () => {
    const ordinary = withOwnedTimestamps([field('email')])
    const trash = withOwnedTimestamps([field('email')], { trash: true })

    expect(ordinary.some((item) => 'name' in item && item.name === 'deletedAt')).toBe(false)
    expect(trash.some((item) => 'name' in item && item.name === 'deletedAt')).toBe(true)
  })
})
