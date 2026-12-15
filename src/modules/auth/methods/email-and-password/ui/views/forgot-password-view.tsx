import { redirect } from 'next/navigation'
import type { AdminViewServerProps } from 'payload'
import { formatAdminURL } from 'payload/shared'
import { tAccessSuite } from '../../../../../../shared/i18n/t-access-suite'
import { GuestLayout } from '../../../../../../shared/ui/guest/guest-layout'
import { GuestLogo } from '../../../../../../shared/ui/guest/guest-logo'
import { guestLogoPropsFromAdminView } from '../../../../../../shared/ui/guest/guest-logo-props'
import { ForgotPasswordForm } from '../components/forgot-password-form'

export async function ForgotPasswordView({
  initPageResult,
  params,
  searchParams,
}: AdminViewServerProps) {
  const { req } = initPageResult
  const { i18n, payload, user } = req
  const {
    admin: {
      routes: { login: loginRoute },
    },
    routes: { admin: adminRoute },
  } = payload.config

  if (user) {
    redirect(adminRoute || '/')
  }

  const loginHref = formatAdminURL({
    adminRoute: adminRoute as `/${string}`,
    path: (loginRoute ?? '/login') as `/${string}`,
  })

  const labels = {
    title: tAccessSuite(i18n.t, 'accessSuite:views:forgotPassword:title'),
    successTitle: tAccessSuite(i18n.t, 'accessSuite:views:forgotPassword:successTitle'),
    backToLogin: tAccessSuite(i18n.t, 'accessSuite:views:common:backToLogin'),
    email: tAccessSuite(i18n.t, 'accessSuite:views:common:email'),
    submit: tAccessSuite(i18n.t, 'accessSuite:views:forgotPassword:submit'),
    submitting: tAccessSuite(i18n.t, 'accessSuite:views:forgotPassword:submitting'),
    success: tAccessSuite(i18n.t, 'accessSuite:views:forgotPassword:success'),
    rateLimited: tAccessSuite(i18n.t, 'accessSuite:views:common:rateLimited'),
    error: tAccessSuite(i18n.t, 'accessSuite:views:forgotPassword:requestFailed'),
  }

  return (
    <GuestLayout
      logo={<GuestLogo {...guestLogoPropsFromAdminView(initPageResult, params, searchParams)} />}
    >
      <ForgotPasswordForm labels={labels} loginHref={loginHref} />
    </GuestLayout>
  )
}
