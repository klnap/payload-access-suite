import type { ComponentProps, ReactNode } from 'react'
import {
  guestClassName,
  guestPage,
  guestPageDescription,
  guestPageHeader,
  guestPageTitle,
} from './guest.styles'
import { GuestAuthLink, GuestPageBackButton } from './guest-page-back'

const guestPageContentStyles = 'access-guest-page__content'

type GuestPageProps = {
  children: ReactNode
  className?: string
}

function GuestPageRoot({ children, className }: GuestPageProps) {
  return <div className={guestClassName(guestPage, className)}>{children}</div>
}

function GuestPageHeader({ className, children }: { className?: string; children: ReactNode }) {
  return <header className={guestClassName(guestPageHeader, className)}>{children}</header>
}

function GuestPageTitle({ className, ...props }: ComponentProps<'h1'>) {
  return <h1 className={guestClassName(guestPageTitle, className)} {...props} />
}

function GuestPageDescription({ className, ...props }: ComponentProps<'p'>) {
  return <p className={guestClassName(guestPageDescription, className)} {...props} />
}

function GuestPageContent({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={guestClassName(guestPageContentStyles, className)}>{children}</div>
}

type GuestPageBackProps =
  | {
      children: ReactNode
      className?: string
      href: string
      onClick?: never
      disabled?: never
    }
  | {
      children: ReactNode
      className?: string
      href?: never
      onClick: () => void
      disabled?: boolean
    }

function GuestPageBack(props: GuestPageBackProps) {
  if ('href' in props && props.href) {
    const { children, className, href } = props
    return (
      <GuestAuthLink
        className={guestClassName('guest-page-back access-guest-page__back', className)}
        href={href}
      >
        {children}
      </GuestAuthLink>
    )
  }

  const { children, className, disabled, onClick } = props as Extract<
    GuestPageBackProps,
    { onClick: () => void }
  >
  return (
    <GuestPageBackButton className={className} disabled={disabled} onClick={onClick}>
      {children}
    </GuestPageBackButton>
  )
}

export const GuestPage = Object.assign(GuestPageRoot, {
  Header: GuestPageHeader,
  Title: GuestPageTitle,
  Description: GuestPageDescription,
  Content: GuestPageContent,
  Back: GuestPageBack,
})
