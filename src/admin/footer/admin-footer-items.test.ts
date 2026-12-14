import { describe, expect, test } from 'bun:test'
import {
  assertSafeFooterHref,
  type FooterMainSlot,
  resolveFooterMainSlots,
  validateFooterItems,
} from '../footer-items'
import type { FooterItem } from './types'

const link = (id: string, extra: Partial<FooterItem> = {}): FooterItem =>
  ({ id, label: id, type: 'link', href: '/collections/x', ...extra }) as FooterItem

const action = (id: string, extra: Partial<FooterItem> = {}): FooterItem =>
  ({ id, label: id, type: 'action', Component: './SupportAction', ...extra }) as FooterItem

/** Flatten resolved slots to readable ids: built-ins by name, custom by item id. */
function order(items: readonly FooterItem[]): string[] {
  return resolveFooterMainSlots(items).map((slot: FooterMainSlot) =>
    slot.kind === 'builtin' ? slot.id : slot.item.id
  )
}

describe('admin footer ordering', () => {
  test('no custom items keeps the built-in order (account, theme)', () => {
    expect(order([])).toEqual(['account', 'theme'])
  })

  test('custom item defaults to the end of the main section', () => {
    expect(order([link('a')])).toEqual(['account', 'theme', 'a'])
  })

  test('before an anchor', () => {
    expect(order([link('a', { placement: { before: 'account' } })])).toEqual([
      'a',
      'account',
      'theme',
    ])
  })

  test('after an anchor', () => {
    expect(order([link('a', { placement: { after: 'account' } })])).toEqual([
      'account',
      'a',
      'theme',
    ])
  })

  test('start and end placement', () => {
    expect(order([link('s', { placement: 'start' }), link('e', { placement: 'end' })])).toEqual([
      's',
      'account',
      'theme',
      'e',
    ])
  })

  test('multiple items on one anchor keep config order', () => {
    expect(
      order([
        link('first', { placement: { after: 'account' } }),
        link('second', { placement: { after: 'account' } }),
        link('before-theme', { placement: { before: 'theme' } }),
      ])
    ).toEqual(['account', 'first', 'second', 'before-theme', 'theme'])
  })

  test('built-in items are never reordered by custom items', () => {
    const ids = order([
      action('x', { placement: { after: 'theme' } }),
      action('y', { placement: 'start' }),
      link('z', { placement: { before: 'account' } }),
    ])
    expect(ids.filter((id) => id === 'account' || id === 'theme')).toEqual(['account', 'theme'])
    expect(ids).toEqual(['y', 'z', 'account', 'theme', 'x'])
  })

  test('resolution is deterministic across calls', () => {
    const items = [link('a', { placement: { after: 'account' } }), link('b')]
    expect(order(items)).toEqual(order(items))
  })
})

describe('admin footer validation', () => {
  test('unknown anchor fails clearly', () => {
    expect(() =>
      validateFooterItems([link('a', { placement: { after: 'logout' } as never })])
    ).toThrow(/invalid placement/)
  })

  test('placement with both before and after is rejected', () => {
    expect(() =>
      validateFooterItems([
        link('a', { placement: { before: 'account', after: 'theme' } as never }),
      ])
    ).toThrow(/invalid placement/)
  })

  test('duplicate ids are rejected', () => {
    expect(() => validateFooterItems([link('a'), action('a')])).toThrow(/duplicate item id "a"/)
  })

  test('built-in ids are reserved', () => {
    for (const id of ['account', 'theme', 'logout']) {
      expect(() => validateFooterItems([link(id)])).toThrow(/reserved/)
    }
  })

  test('empty id and empty label are rejected', () => {
    expect(() => validateFooterItems([link('  ')])).toThrow(/non-empty string id/)
    expect(() => validateFooterItems([link('a', { label: '' })])).toThrow(/non-empty label/)
  })

  test('action items require a native Payload component reference', () => {
    expect(() => validateFooterItems([action('a')])).not.toThrow()
    expect(() => validateFooterItems([action('a', { label: '' })])).toThrow(/non-empty label/)
    expect(() =>
      validateFooterItems([{ id: 'a', label: 'a', type: 'action' } as FooterItem])
    ).toThrow(/Payload Component reference/)
  })

  test('valid items pass validation', () => {
    expect(() =>
      validateFooterItems([
        link('a', { placement: { after: 'account' } }),
        action('b', { placement: 'start' }),
      ])
    ).not.toThrow()
  })
})

describe('admin footer href safety', () => {
  test.each([
    '/collections/projects',
    'https://example.com/support',
    'http://example.com',
    'mailto:support@example.com',
  ])('allows %s', (href) => {
    expect(() => assertSafeFooterHref('x', href)).not.toThrow()
  })

  test.each([
    'javascript:alert(1)',
    'data:text/html,hi',
    'vbscript:x',
    '//evil.example',
    'relative/path',
    'ftp://x',
  ])('rejects %s', (href) => {
    expect(() => assertSafeFooterHref('x', href)).toThrow()
  })

  test('unsafe href fails item validation', () => {
    expect(() =>
      validateFooterItems([link('a', { href: 'javascript:alert(1)' } as never)])
    ).toThrow(/unsafe scheme/)
  })
})
