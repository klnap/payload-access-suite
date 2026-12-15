import { redirect } from 'next/navigation'
import type { AdminViewServerProps } from 'payload'
import { tAccessSuite } from '../../../../../../shared/i18n/t-access-suite'
import { GuestLayout } from '../../../../../../shared/ui/guest/guest-layout'
import { GuestLogo } from '../../../../../../shared/ui/guest/guest-logo'
import { guestLogoPropsFromAdminView } from '../../../../../../shared/ui/guest/guest-logo-props'
import { GuestPage } from '../../../../../../shared/ui/guest/guest-page'
import { ResetPasswordTokenFromQuery } from '../components/reset-password-token-from-query'

/**
 * The page behind an emailed password link (`/reset-password?token=` or `/set-password?token=`): the two flows
 * differ only in copy, so one view renders both.
 */
export function PasswordTokenView({
  flow,
  initPageResult,
  params,
  searchParams,
}: AdminViewServerProps & { flow: 'reset' | 'set' }) {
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

  const view = flow === 'set' ? 'setPassword' : 'resetPassword'
  const labels = {
    password: tAccessSuite(i18n.t, 'accessSuite:views:common:password'),
    confirmPassword: tAccessSuite(i18n.t, 'accessSuite:views:common:confirmPassword'),
    submit: tAccessSuite(i18n.t, `accessSuite:views:${view}:submit`),
    error: tAccessSuite(i18n.t, 'accessSuite:views:resetPassword:linkUnavailable'),
    passwordMismatch: tAccessSuite(i18n.t, 'accessSuite:rbac:changePasswordMismatch'),
    linkUnavailable: tAccessSuite(i18n.t, `accessSuite:views:${view}:linkUnavailable`),
    passwordPolicy: tAccessSuite(i18n.t, 'accessSuite:rbac:passwordPolicyMessage'),
    passwordTooLong: tAccessSuite(i18n.t, 'accessSuite:views:common:passwordTooLong'),
    rateLimited: tAccessSuite(i18n.t, 'accessSuite:views:common:rateLimited'),
    requestFailed: tAccessSuite(i18n.t, 'accessSuite:rbac:passwordUpdateFailed'),
    submitting: tAccessSuite(i18n.t, `accessSuite:views:${view}:submitting`),
    nextStep: tAccessSuite(i18n.t, 'accessSuite:views:resetPassword:nextStep'),
    requestNewLink: tAccessSuite(i18n.t, 'accessSuite:views:resetPassword:requestNewLink'),
    success: tAccessSuite(i18n.t, 'accessSuite:views:resetPassword:success'),
    backToLogin: tAccessSuite(i18n.t, 'accessSuite:views:common:backToLogin'),
    revealShow: tAccessSuite(i18n.t, 'accessSuite:views:password:revealShow'),
    revealHide: tAccessSuite(i18n.t, 'accessSuite:views:password:revealHide'),
  }

  return (
    <GuestLayout
      logo={<GuestLogo {...guestLogoPropsFromAdminView(initPageResult, params, searchParams)} />}
    >
      <GuestPage>
        <GuestPage.Header>
          <GuestPage.Title>
            {tAccessSuite(i18n.t, `accessSuite:views:${view}:title`)}
          </GuestPage.Title>
        </GuestPage.Header>
        <GuestPage.Content>
          <ResetPasswordTokenFromQuery
            adminRoute={adminRoute || '/'}
            flow={flow}
            labels={labels}
            loginRoute={loginRoute || '/login'}
          />
        </GuestPage.Content>
      </GuestPage>
    </GuestLayout>
  )
}
