import type { PayloadComponent } from 'payload'

/**
 * Extra items for the Admin sidebar user menu (`UserFooter`).
 *
 * Custom actions use native Payload component references and import-map resolution.
 */

/** Built-in items the custom placement can be anchored to. */
export type FooterAnchor = 'account' | 'theme'

/**
 * `start` / `end` place the item at the edge of the main section.
 * `before` / `after` place it next to one built-in anchor.
 * Omitted → `end`.
 */
export type FooterPlacement =
  | 'start'
  | 'end'
  | { readonly before: FooterAnchor }
  | { readonly after: FooterAnchor }

/** Icons provided by the plugin. Custom components render them with `FooterIcon`. */
export type FooterIconName = 'life-buoy' | 'external'

type FooterItemBase = {
  /** Stable id. Unique across the footer; must not equal a built-in id (`account`, `theme`, `logout`). */
  readonly id: string
  readonly label: string
  readonly icon?: FooterIconName
  readonly placement?: FooterPlacement
}

/**
 * Navigation link.
 * - `/…` → Admin-relative route (resolved with `formatAdminURL`).
 * - `https:` / `http:` / `mailto:` → external (opens in a new tab with `noopener noreferrer`).
 * Any other scheme is rejected at plugin init.
 */
export type FooterLinkItem = FooterItemBase & {
  readonly type: 'link'
  readonly href: string
}

/**
 * Custom menu item rendered through Payload's native component import map. It receives `{ id,
 * label, icon }` and should render a native menu item. Server-side authorization remains the
 * application's responsibility.
 */
export type FooterActionItem = FooterItemBase & {
  readonly type: 'action'
  readonly Component: Exclude<PayloadComponent, false>
}

export type FooterItem = FooterLinkItem | FooterActionItem

export type AdminOptions = {
  /** Show the Access Suite Access Hub in Admin. Identity and security integrations remain installed. Default: true. */
  readonly accessHub?: boolean
  readonly footer?: {
    readonly items?: readonly FooterItem[]
  }
}
