import { describe, expect, test } from 'bun:test'
import { toPayloadWhere, UnsupportedAuthStoreQuery } from './where'

const clause = (over: Record<string, unknown>) =>
  ({
    operator: 'eq',
    connector: 'AND',
    mode: 'sensitive',
    field: 'token',
    value: 'x',
    ...over,
  }) as never

describe('toPayloadWhere', () => {
  test('empty input matches everything', () => {
    expect(toPayloadWhere(undefined)).toEqual({})
    expect(toPayloadWhere([])).toEqual({})
  })

  test('maps the supported operators', () => {
    expect(toPayloadWhere([clause({})])).toEqual({ token: { equals: 'x' } })
    expect(toPayloadWhere([clause({ operator: 'ne' })])).toEqual({ token: { not_equals: 'x' } })
    expect(toPayloadWhere([clause({ operator: 'lt', value: 5 })])).toEqual({
      token: { less_than: 5 },
    })
    expect(toPayloadWhere([clause({ operator: 'lte', value: 5 })])).toEqual({
      token: { less_than_equal: 5 },
    })
    expect(toPayloadWhere([clause({ operator: 'gt', value: 5 })])).toEqual({
      token: { greater_than: 5 },
    })
    expect(toPayloadWhere([clause({ operator: 'gte', value: 5 })])).toEqual({
      token: { greater_than_equal: 5 },
    })
    expect(toPayloadWhere([clause({ operator: 'in', value: ['a', 'b'] })])).toEqual({
      token: { in: ['a', 'b'] },
    })
    expect(toPayloadWhere([clause({ operator: 'not_in', value: ['a'] })])).toEqual({
      token: { not_in: ['a'] },
    })
  })

  test('null values keep their meaning', () => {
    expect(toPayloadWhere([clause({ value: null })])).toEqual({ token: { equals: null } })
    expect(toPayloadWhere([clause({ operator: 'ne', value: null })])).toEqual({
      token: { not_equals: null },
    })
  })

  test('dates become ISO strings', () => {
    const at = new Date('2026-01-02T03:04:05.000Z')
    expect(toPayloadWhere([clause({ field: 'expiresAt', operator: 'lt', value: at })])).toEqual({
      expiresAt: { less_than: '2026-01-02T03:04:05.000Z' },
    })
  })

  test('AND clauses are all required', () => {
    expect(
      toPayloadWhere([
        clause({ field: 'userId', value: 'u' }),
        clause({ field: 'token', value: 't' }),
      ])
    ).toEqual({ and: [{ userId: { equals: 'u' } }, { token: { equals: 't' } }] })
  })

  test('OR clauses form one alternative group combined with the AND clauses', () => {
    expect(
      toPayloadWhere([
        clause({ field: 'userId', value: 'u' }),
        clause({ field: 'token', value: 'a', connector: 'OR' }),
        clause({ field: 'token', value: 'b', connector: 'OR' }),
      ])
    ).toEqual({
      and: [
        { userId: { equals: 'u' } },
        { or: [{ token: { equals: 'a' } }, { token: { equals: 'b' } }] },
      ],
    })
  })

  test('refuses operators with no exact Payload equivalent', () => {
    for (const operator of ['contains', 'starts_with', 'ends_with']) {
      expect(() => toPayloadWhere([clause({ operator })])).toThrow(UnsupportedAuthStoreQuery)
    }
  })

  test('refuses case-insensitive matching', () => {
    expect(() => toPayloadWhere([clause({ mode: 'insensitive' })])).toThrow(/insensitive/)
  })
})
