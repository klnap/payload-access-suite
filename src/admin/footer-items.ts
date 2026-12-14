import type { FooterAnchor, FooterItem, FooterPlacement } from './footer/types'

/** Built-in main-section items, in their default order. Anchors resolve against this list. */
const FOOTER_MAIN_BUILTIN_IDS: readonly FooterAnchor[] = ['account', 'theme']

/** Ids owned by the plugin (main section + the logout section). Custom items may not reuse them. */
const RESERVED_IDS: readonly string[] = [...FOOTER_MAIN_BUILTIN_IDS, 'logout']

export type FooterMainSlot =
  | { readonly kind: 'builtin'; readonly id: FooterAnchor }
  | { readonly kind: 'custom'; readonly item: FooterItem }

const SAFE_EXTERNAL_PROTOCOLS = new Set(['https:', 'http:', 'mailto:'])

/** Throws when an href would navigate to an unsafe scheme or is not an Admin path / allowed external URL. */
export function assertSafeFooterHref(id: string, href: string): void {
  if (href.startsWith('/') && !href.startsWith('//') && !href.includes('\\')) return
  let protocol: string
  try {
    protocol = new URL(href).protocol
  } catch {
    throw new Error(
      `accessSuite footer: item "${id}" href must be an Admin path starting with "/" or an absolute http(s)/mailto URL`
    )
  }
  if (!SAFE_EXTERNAL_PROTOCOLS.has(protocol)) {
    throw new Error(`accessSuite footer: item "${id}" href uses unsafe scheme "${protocol}"`)
  }
}

function validatePlacement(id: string, placement: FooterPlacement | undefined): void {
  if (placement === undefined || placement === 'start' || placement === 'end') return
  if (typeof placement === 'object' && placement !== null) {
    const hasBefore = 'before' in placement
    const hasAfter = 'after' in placement
    const anchor = hasBefore ? placement.before : hasAfter ? placement.after : undefined
    if (hasBefore !== hasAfter && anchor && FOOTER_MAIN_BUILTIN_IDS.includes(anchor)) return
  }
  throw new Error(
    `accessSuite footer: item "${id}" has an invalid placement; use "start", "end", { before } or { after } with one of: ${FOOTER_MAIN_BUILTIN_IDS.join(', ')}`
  )
}

/** Validates the whole item list. Throws on the first problem so misconfiguration fails at boot. */
export function validateFooterItems(items: readonly FooterItem[]): void {
  const seen = new Set<string>()
  for (const item of items) {
    const id = typeof item?.id === 'string' ? item.id : ''
    if (id.trim() === '')
      throw new Error('accessSuite footer: every item needs a non-empty string id')
    if (RESERVED_IDS.includes(id)) {
      throw new Error(`accessSuite footer: id "${id}" is reserved by the plugin`)
    }
    if (seen.has(id)) throw new Error(`accessSuite footer: duplicate item id "${id}"`)
    seen.add(id)
    if (typeof item.label !== 'string' || item.label.trim() === '') {
      throw new Error(`accessSuite footer: item "${id}" needs a non-empty label`)
    }
    validatePlacement(id, item.placement)
    if (item.type === 'link') {
      assertSafeFooterHref(id, item.href)
    } else if (item.type === 'action') {
      const component = item.Component
      if (
        (typeof component === 'string' && component.trim() !== '') ||
        (component && typeof component === 'object' && component.path.trim() !== '')
      ) {
        continue
      }
      throw new Error(`accessSuite footer: action item "${id}" needs a Payload Component reference`)
    } else {
      throw new Error(`accessSuite footer: item "${id}" has an unknown type`)
    }
  }
}

function placementKey(placement: FooterPlacement | undefined): string {
  if (placement === undefined) return 'end'
  if (typeof placement === 'string') return placement
  if ('before' in placement) return `before:${placement.before}`
  return `after:${placement.after}`
}

/**
 * Deterministic main-section order:
 * 1. `start` items, in config order.
 * 2. For each built-in anchor in default order: `before` items, the built-in, then `after` items.
 * 3. `end` items, in config order.
 * Built-in items keep their relative order; multiple items on one anchor keep config order.
 */
export function resolveFooterMainSlots(items: readonly FooterItem[]): FooterMainSlot[] {
  validateFooterItems(items)
  const keyed = items.map((item) => ({ item, key: placementKey(item.placement) }))
  const forKey = (key: string): FooterMainSlot[] =>
    keyed
      .filter((entry) => entry.key === key)
      .map((entry) => ({ kind: 'custom', item: entry.item }))

  const slots: FooterMainSlot[] = [...forKey('start')]
  for (const anchor of FOOTER_MAIN_BUILTIN_IDS) {
    slots.push(...forKey(`before:${anchor}`))
    slots.push({ kind: 'builtin', id: anchor })
    slots.push(...forKey(`after:${anchor}`))
  }
  slots.push(...forKey('end'))
  return slots
}
