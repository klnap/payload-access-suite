import type { ReactNode } from 'react'
import type { FooterIconName } from '../footer/types'

/** Slot data plus native server-rendered component elements passed to the client menu. */
export type UserFooterSlot =
  | { readonly kind: 'account' }
  | { readonly kind: 'theme' }
  | {
      readonly kind: 'link'
      readonly id: string
      readonly label: string
      readonly icon?: FooterIconName
      readonly href: string
      readonly external: boolean
    }
  | {
      readonly kind: 'action'
      readonly id: string
      readonly label: string
      readonly icon?: FooterIconName
      readonly component: ReactNode
    }

export const DEFAULT_SLOTS: readonly UserFooterSlot[] = [{ kind: 'account' }, { kind: 'theme' }]
