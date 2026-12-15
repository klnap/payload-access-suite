'use client'

import { Button, useConfig } from '@payloadcms/ui'
import { useCallback, useState } from 'react'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import {
  downloadCredentials,
  offerBrowserPasswordSave,
} from '../../../../shared/ui/guest/browser-credential-save'
import { GuestPage } from '../../../../shared/ui/guest/guest-page'
import { guestForm } from '../../../../shared/ui/guest/guest-payload-form'
import { GeneratedPasswordField } from '../../methods/email-and-password/ui/components/generated-password-field'
import { signInWithEmailAndRedirect } from '../hooks/sign-in-email-redirect'

type Props = {
  adminRoute: string
  email: string
  password: string
  heading: string
  description: string
  passwordLabel: string
  labels: {
    downloadCredentials: string
    signingIn: string
    signIn: string
  }
  unauthorizedMessage?: string
  onBeforeDownload?: () => void
}

export function AccountReadyPanel({
  adminRoute,
  email,
  password,
  heading,
  description,
  passwordLabel,
  labels,
  unauthorizedMessage,
  onBeforeDownload,
}: Props) {
  const { t } = useAccessSuiteTranslation()
  const { config } = useConfig()
  const [loginPending, setLoginPending] = useState(false)
  const redirectTo = adminRoute || '/'

  const onLogin = useCallback(async () => {
    setLoginPending(true)
    await offerBrowserPasswordSave(email, password)
    const ok = await signInWithEmailAndRedirect({
      adminRoute,
      email,
      password,
      loginRoute: config.admin.routes.login ?? '/login',
      redirectTo,
      unauthorizedMessage: unauthorizedMessage ?? t('accessSuite:views:common:unauthorized'),
      rateLimited: t('accessSuite:views:common:rateLimited'),
      failed: t('accessSuite:views:common:genericError'),
    })
    if (!ok) setLoginPending(false)
  }, [adminRoute, config.admin.routes.login, email, password, redirectTo, t, unauthorizedMessage])

  return (
    <GuestPage>
      <GuestPage.Header>
        <GuestPage.Title>{heading}</GuestPage.Title>
        <GuestPage.Description>{description}</GuestPage.Description>
      </GuestPage.Header>
      <GuestPage.Content>
        <div className={guestForm}>
          <GeneratedPasswordField label={passwordLabel} password={password} />
          <div className='access-guest-ready-actions'>
            <Button
              buttonStyle='secondary'
              disabled={loginPending}
              onClick={() => {
                onBeforeDownload?.()
                downloadCredentials({ adminRoute, email, password })
              }}
              margin={false}
              size='large'
              type='button'
            >
              {labels.downloadCredentials}
            </Button>
            <Button
              buttonStyle='primary'
              disabled={loginPending}
              onClick={() => void onLogin()}
              margin={false}
              size='large'
              type='button'
            >
              {loginPending ? labels.signingIn : labels.signIn}
            </Button>
          </div>
        </div>
      </GuestPage.Content>
    </GuestPage>
  )
}
