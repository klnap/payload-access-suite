import type { ReactNode } from 'react'
import { guestLayoutContent, guestLayoutLogo, guestLayoutRoot } from './guest.styles'
import { GuestSecurityMeta } from './guest-security-meta'
import { GuestThemeToggle } from './guest-theme-toggle'

type Props = {
  children: ReactNode
  logo?: ReactNode
  showThemeToggle?: boolean
}

/**
 * Layout for unauthenticated admin routes (login, invite accept, password reset, …).
 * Rendered inside Payload `MinimalTemplate` with the stock admin login CSS hooks.
 */
export function GuestLayout({ children, logo, showThemeToggle = true }: Props) {
  return (
    <>
      <GuestSecurityMeta />
      {showThemeToggle ? (
        <div className='access-guest-controls'>
          <GuestThemeToggle />
        </div>
      ) : null}
      <main className={guestLayoutRoot}>
        <div className={guestLayoutContent}>
          {logo ? <div className={guestLayoutLogo}>{logo}</div> : null}
          {children}
        </div>
      </main>
    </>
  )
}
