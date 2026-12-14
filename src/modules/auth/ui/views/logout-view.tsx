import type { AdminViewServerProps } from 'payload'
import { GuestLayout } from '../../../../shared/ui/guest/guest-layout'
import { GuestLogo } from '../../../../shared/ui/guest/guest-logo'
import { guestLogoPropsFromAdminView } from '../../../../shared/ui/guest/guest-logo-props'
import { LogoutClient } from '../components/logout-client'

function Logout({
  inactivity,
  initPageResult,
  params,
  searchParams,
}: AdminViewServerProps & { inactivity?: boolean }) {
  const adminRoute = initPageResult.req.payload.config.routes.admin || '/'
  const raw = searchParams?.redirect
  const redirect = Array.isArray(raw) ? raw[0] : raw

  return (
    <GuestLayout
      logo={<GuestLogo {...guestLogoPropsFromAdminView(initPageResult, params, searchParams)} />}
    >
      <LogoutClient adminRoute={adminRoute} inactivity={inactivity} redirect={redirect} />
    </GuestLayout>
  )
}

/** Replaces Payload stock logout — Better Auth sign-out, then clear client auth state. */
export function LogoutView(props: AdminViewServerProps) {
  return <Logout {...props} />
}

export function LogoutInactivity(props: AdminViewServerProps) {
  return <Logout {...props} inactivity />
}
