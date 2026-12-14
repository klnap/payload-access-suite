import type { AdminViewServerProps } from 'payload'
import { GuestLayout } from '../../../../shared/ui/guest/guest-layout'
import { GuestLogo } from '../../../../shared/ui/guest/guest-logo'
import { guestLogoPropsFromAdminView } from '../../../../shared/ui/guest/guest-logo-props'
import { getLoginViewLabels } from '../../../auth/ui/index'
import { InviteAcceptClientGate } from '../components/invite-accept-client-gate'

/**
 * Public invite accept (admin custom view; path is relative to `routes.admin`).
 * Token in URL is stripped client-side after first paint; POST validates secret.
 */
export async function InviteAcceptView({
  initPageResult,
  params,
  searchParams,
}: AdminViewServerProps) {
  const { req } = initPageResult
  const { payload, i18n } = req
  const {
    routes: { admin: adminRoute },
  } = payload.config

  const labels = getLoginViewLabels(
    i18n.t.bind(i18n) as import('../../../auth/ui/hooks/get-login-labels').LoginTranslate
  )

  return (
    <GuestLayout
      logo={<GuestLogo {...guestLogoPropsFromAdminView(initPageResult, params, searchParams)} />}
    >
      {/* React 19 hoists this into <head>: the token-bearing page must not leak it via Referer. */}
      <meta content='no-referrer' name='referrer' />
      <InviteAcceptClientGate
        adminRoute={adminRoute || '/'}
        unauthorizedLabel={labels.unauthorized}
      />
    </GuestLayout>
  )
}
