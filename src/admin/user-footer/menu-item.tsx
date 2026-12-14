'use client'

import { Menu } from '@base-ui/react/menu'
import type { ReactNode } from 'react'
import { userFooter } from './styles'

export type FooterMenuItemProps = {
  readonly label: string
  readonly icon?: ReactNode
  readonly disabled?: boolean
  /** With `external`, renders an anchor (`target=_blank`, `noopener noreferrer`). */
  readonly href?: string
  readonly external?: boolean
  readonly onSelect?: () => void
}

/**
 * The single menu-row primitive for every footer entry. Built-in and app-registered items both use it,
 * so typography, spacing, hover/focus/disabled states and theme colours stay identical.
 */
export function FooterMenuItem({
  disabled,
  external,
  href,
  icon,
  label,
  onSelect,
}: FooterMenuItemProps) {
  const className = userFooter.menuItem()
  const content = (
    <span className={userFooter.menuItemRow()}>
      {icon}
      <span className={userFooter.menuItemLabel()}>{label}</span>
    </span>
  )
  if (href && external) {
    return (
      <Menu.Item
        className={className}
        closeOnClick
        disabled={disabled}
        nativeButton={false}
        render={<a href={href} rel='noopener noreferrer' target='_blank' />}
      >
        {content}
      </Menu.Item>
    )
  }
  return (
    <Menu.Item className={className} closeOnClick disabled={disabled} onClick={onSelect}>
      {content}
    </Menu.Item>
  )
}
