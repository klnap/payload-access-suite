'use client'

import type { ComponentProps } from 'react'
import { guestClassName } from './guest.styles'
import { guestInlineLink } from './guest-payload-form'

const backLink = guestInlineLink
const backButton = `${guestInlineLink} guest-page-back access-guest-page__back`

type LinkProps = ComponentProps<'a'> & {
  href: string
}

export function GuestAuthLink({ className, children, href, ...props }: LinkProps) {
  return (
    <a className={guestClassName(backLink, className)} href={href} {...props}>
      {children}
    </a>
  )
}

type ButtonProps = {
  children: ComponentProps<'button'>['children']
  className?: string
  disabled?: boolean
  onClick: () => void
}

export function GuestPageBackButton({ children, className, disabled, onClick }: ButtonProps) {
  return (
    <button
      className={guestClassName(backButton, className)}
      disabled={disabled}
      onClick={onClick}
      type='button'
    >
      {children}
    </button>
  )
}
