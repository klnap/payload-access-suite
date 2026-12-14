import { RenderServerComponent } from '@payloadcms/ui/elements/RenderServerComponent'
import { redirect } from 'next/navigation'
import type { AdminViewServerProps, Payload, PayloadRequest } from 'payload'
import { getSafeRedirect } from 'payload/shared'
import type { ReactNode } from 'react'
import { resolveLoginAuthError } from '../../../../better-auth/auth-login-errors'
import { requestHasPendingLoginOtpCookie } from '../../../../better-auth/cookie-names'
import { GuestLayout } from '../../../../shared/ui/guest/guest-layout'
import { GuestLogo } from '../../../../shared/ui/guest/guest-logo'
import { guestLogoPropsFromAdminView } from '../../../../shared/ui/guest/guest-logo-props'
import { isAdminPanelUser } from '../../../rbac/index'
import { LoginAuthErrorToast } from '../components/login-auth-error-toast'
import { LoginForm } from '../components/login-form'
import { getLoginViewLabels } from '../hooks/get-login-labels'
import { resolveLoginCustomFromConfig } from '../hooks/login-custom'

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)

/** Mirrors Payload stock LoginView; form posts to Better Auth. */
export async function LoginView({ initPageResult, params, searchParams }: AdminViewServerProps) {
  const { locale, permissions, req } = initPageResult
  const { i18n, payload, user } = req
  const {
    admin: { components: { afterLogin, beforeLogin } = {} },
  } = payload.config
  const serverProps = { i18n, locale, params, payload, permissions, searchParams, user }

  return (
    <LoginScreen
      config={payload.config}
      headers={req.headers}
      i18n={i18n}
      searchParams={searchParams}
      user={user}
      logo={<GuestLogo {...guestLogoPropsFromAdminView(initPageResult, params, searchParams)} />}
      beforeLogin={RenderServerComponent({
        Component: beforeLogin,
        importMap: payload.importMap,
        serverProps,
      })}
      afterLogin={RenderServerComponent({
        Component: afterLogin,
        importMap: payload.importMap,
        serverProps,
      })}
    />
  )
}

type LoginScreenProps = {
  config: Payload['config']
  headers: Headers
  i18n: PayloadRequest['i18n']
  searchParams?: Record<string, string | string[] | undefined>
  /** User resolved and verified by the host's server-side authentication. */
  user: unknown
  logo: ReactNode
  beforeLogin?: ReactNode
  afterLogin?: ReactNode
}

/** Shared Access Suite login screen rendered inside the native Payload login view. */
async function LoginScreen({
  config,
  headers,
  i18n,
  searchParams,
  user,
  logo,
  beforeLogin,
  afterLogin,
}: LoginScreenProps) {
  const {
    routes: { admin: adminRoute },
  } = config
  const fallback = adminRoute || '/'
  const redirectParam = first(searchParams?.redirect)
  const redirectTo = getSafeRedirect({
    fallbackTo: fallback,
    redirectTo: redirectParam ?? fallback,
  })

  const baError = first(searchParams?.error)
  const queryAuthError = first(searchParams?.authError)
  const authError = resolveLoginAuthError({
    betterAuthError: baError ?? null,
    queryAuthError: queryAuthError ?? null,
  })

  const cookie = headers.get('cookie')
  const pendingLoginOtp = requestHasPendingLoginOtpCookie(cookie)

  if (isAdminPanelUser(user) && !pendingLoginOtp) {
    redirect(redirectTo)
  }

  const loginCustom = resolveLoginCustomFromConfig(config)

  // SAFETY: Payload's bound translator accepts the same key/options contract as LoginTranslate.
  const labels = getLoginViewLabels(
    i18n.t.bind(i18n) as import('../hooks/get-login-labels').LoginTranslate
  )

  return (
    <GuestLayout logo={logo}>
      {beforeLogin}
      <LoginAuthErrorToast authError={authError} message={labels.accessDenied} />
      <LoginForm
        adminRoute={adminRoute || '/'}
        emailAndPassword={loginCustom.emailAndPassword}
        forgotRoute={loginCustom.forgotRoute}
        labels={labels}
        loginOtp={loginCustom.loginOtp}
        pendingLoginOtp={pendingLoginOtp && loginCustom.loginOtp}
        redirectTo={redirectTo}
      />
      {afterLogin}
    </GuestLayout>
  )
}
