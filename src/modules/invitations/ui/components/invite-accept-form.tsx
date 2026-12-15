'use client'

import { Button, toast } from '@payloadcms/ui'
import { type FormEvent, useCallback, useState } from 'react'
import { HttpJsonError, postAuthJson } from '../../../../shared/http/json-fetch'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { ACCESS_SUITE_AUTH_ROUTES } from '../../../../shared/paths/auth-routes'
import { offerBrowserPasswordSave } from '../../../../shared/ui/guest/browser-credential-save'
import { GuestPage } from '../../../../shared/ui/guest/guest-page'
import { guestForm, guestFormInputWrap } from '../../../../shared/ui/guest/guest-payload-form'
import { AccountReadyPanel } from '../../../auth/ui/index'
import { markInviteAccepted } from '../hooks/invite-accept-token-storage'
import { InviteAcceptInvalidPanel } from './invite-accept-invalid-panel'

type Props = {
  adminRoute: string
  invitationId: string
  token: string
  email: string
  unauthorizedLabel: string
}

export type InviteAcceptFormProps = Props

/** Invite accept — activates the account with a generated password. */
export function InviteAcceptForm({
  adminRoute,
  invitationId,
  token,
  email,
  unauthorizedLabel,
}: Props) {
  const { t } = useAccessSuiteTranslation()
  const inviteTitle = t('accessSuite:rbac:adminViewTitleInviteAccept')
  const [pending, setPending] = useState(false)
  const [password, setPassword] = useState('')
  const [done, setDone] = useState(false)
  const [acceptError, setAcceptError] = useState<'unavailable' | 'retry' | null>(null)

  const onActivate = useCallback(
    async (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault()
      setPending(true)
      setAcceptError(null)
      try {
        const acceptBody = await postAuthJson<{
          status?: boolean
          error?: string
          generatedPassword?: string
        }>(ACCESS_SUITE_AUTH_ROUTES.invitations.accept, { invitationId, token })
        if (acceptBody.error || !acceptBody.status) {
          setAcceptError('retry')
          toast.error(t('accessSuite:views:inviteAccept:failed'))
          return
        }
        const generated = acceptBody.generatedPassword
        if (!generated) {
          setAcceptError('retry')
          toast.error(t('accessSuite:views:inviteAccept:failed'))
          return
        }
        setPassword(generated)
        markInviteAccepted()
        offerBrowserPasswordSave(email, generated)
        toast.success(t('accessSuite:views:inviteAccept:completedTitle'))
        setDone(true)
      } catch (error) {
        if (error instanceof HttpJsonError && error.code === 'INVITATION_UNAVAILABLE') {
          toast.error(t('accessSuite:views:inviteAccept:unavailableTitle'))
          setAcceptError('unavailable')
        } else {
          setAcceptError('retry')
          toast.error(t('accessSuite:views:inviteAccept:failed'))
        }
      } finally {
        setPending(false)
      }
    },
    [email, invitationId, t, token]
  )

  if (done) {
    return (
      <AccountReadyPanel
        adminRoute={adminRoute}
        description={t('accessSuite:views:inviteAccept:readyDescription')}
        email={email}
        heading={t('accessSuite:views:inviteAccept:readyHeading')}
        labels={{
          downloadCredentials: t('accessSuite:views:inviteAccept:downloadCredentials'),
          signIn: t('accessSuite:views:inviteAccept:signIn'),
          signingIn: t('accessSuite:views:inviteAccept:signingIn'),
        }}
        password={password}
        passwordLabel={t('accessSuite:views:inviteAccept:generatedPassword')}
        unauthorizedMessage={unauthorizedLabel}
      />
    )
  }

  if (acceptError === 'unavailable') return <InviteAcceptInvalidPanel adminRoute={adminRoute} />

  return (
    <GuestPage>
      <GuestPage.Header>
        <GuestPage.Title>{inviteTitle}</GuestPage.Title>
        <GuestPage.Description>
          {t('accessSuite:views:inviteAccept:description')}
        </GuestPage.Description>
      </GuestPage.Header>
      <GuestPage.Content>
        <form className={guestForm} onSubmit={(e) => void onActivate(e)}>
          <div className={guestFormInputWrap}>
            <div className='field-type email'>
              <label className='field-label' htmlFor='field-email'>
                {t('accessSuite:rbac:fieldEmail')}
              </label>
              <div className='field-type__wrap'>
                <input
                  aria-readonly='true'
                  autoComplete='username'
                  id='field-email'
                  name='username'
                  readOnly
                  tabIndex={-1}
                  type='email'
                  value={email}
                />
              </div>
            </div>
          </div>
          <div className='form-submit'>
            <Button buttonStyle='primary' disabled={pending} size='large' type='submit'>
              {pending
                ? t('accessSuite:views:inviteAccept:activating')
                : acceptError === 'retry'
                  ? t('accessSuite:views:inviteAccept:retry')
                  : t('accessSuite:views:inviteAccept:activate')}
            </Button>
          </div>
        </form>
      </GuestPage.Content>
    </GuestPage>
  )
}
