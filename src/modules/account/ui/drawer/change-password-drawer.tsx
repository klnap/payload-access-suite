'use client'

import {
  Button,
  ConfirmationModal,
  Drawer,
  FieldLabel,
  toast,
  useDrawerSlug,
  useModal,
} from '@payloadcms/ui'
import { type FormEvent, type ReactNode, useCallback, useState } from 'react'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { notifyPasswordEmailRequest } from '../../../../shared/ui/notify-password-email'
import { IconPasswordHidden, IconPasswordVisible } from '../../../auth/ui/index'
import { changeAccountPassword } from '../api/change-account-password-api'
import { requestAccountPasswordReset } from '../api/request-account-password-reset-api'

const forgotModalSlug = 'access-account-forgot-current-password'

type Props = {
  email: string
}

type PasswordInputProps = {
  autoComplete: 'current-password' | 'new-password'
  label: string
  labelAside?: ReactNode
  name: string
  revealHide: string
  revealShow: string
}

function AccountPasswordInput({
  autoComplete,
  label,
  labelAside,
  name,
  revealHide,
  revealShow,
}: PasswordInputProps) {
  const [shown, setShown] = useState(false)

  return (
    <div className='field-type password access-account-password-field'>
      <div className='access-account-password-field__label'>
        <FieldLabel label={label} path={name} required />
        {labelAside}
      </div>
      <div className='field-type__wrap'>
        <input
          autoComplete={autoComplete}
          id={`field-${name}`}
          name={name}
          required
          type={shown ? 'text' : 'password'}
        />
        <Button
          aria-label={shown ? revealHide : revealShow}
          aria-pressed={shown}
          buttonStyle='none'
          className='access-account-password-field__reveal'
          margin={false}
          onClick={() => setShown((value) => !value)}
          size='small'
          type='button'
        >
          {shown ? <IconPasswordVisible /> : <IconPasswordHidden />}
        </Button>
      </div>
    </div>
  )
}

/** Security tab — change password inside Payload Drawer (invite pattern). */
export function ChangePasswordDrawer({ email }: Props) {
  const { t } = useAccessSuiteTranslation()
  const drawerSlug = useDrawerSlug('access-account-change-password')
  const { openModal, closeModal } = useModal()
  const [pending, setPending] = useState(false)
  const [forgotBusy, setForgotBusy] = useState(false)
  const revealShow = t('accessSuite:views:password:revealShow')
  const revealHide = t('accessSuite:views:password:revealHide')

  const forgotConfirmBody = email.trim()
    ? t('accessSuite:rbac:sendResetPasswordConfirmBodyWithEmail', { email: email.trim() })
    : t('accessSuite:rbac:sendResetPasswordConfirmBody')

  const onConfirmForgot = async () => {
    if (forgotBusy) return
    setForgotBusy(true)
    try {
      await notifyPasswordEmailRequest(t, requestAccountPasswordReset)
    } finally {
      setForgotBusy(false)
    }
  }

  const onSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      const form = event.currentTarget
      const currentPassword = String(new FormData(form).get('current-password') ?? '')
      const newPassword = String(new FormData(form).get('new-password') ?? '')
      const confirm = String(new FormData(form).get('confirm-password') ?? '')
      if (newPassword !== confirm) {
        toast.error(t('accessSuite:rbac:changePasswordMismatch'))
        return
      }
      if (newPassword.length < 8) {
        toast.error(t('accessSuite:rbac:changePasswordTooShort'))
        return
      }
      setPending(true)
      try {
        await changeAccountPassword({ currentPassword, newPassword })
        toast.success(t('accessSuite:rbac:changePasswordSuccess'))
        form.reset()
        closeModal(drawerSlug)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t('accessSuite:rbac:changePasswordFailed'))
      } finally {
        setPending(false)
      }
    },
    [closeModal, drawerSlug, t]
  )

  return (
    <>
      <Button
        buttonStyle='primary'
        className='!m-0'
        onClick={() => openModal(drawerSlug)}
        type='button'
      >
        {t('accessSuite:rbac:changePasswordSubmit')}
      </Button>
      <Drawer
        className='access-account-password-drawer'
        slug={drawerSlug}
        title={t('accessSuite:rbac:changePasswordDrawerTitle')}
      >
        <form className='access-account-password-form' onSubmit={(e) => void onSubmit(e)}>
          <div className='render-fields'>
            <AccountPasswordInput
              autoComplete='current-password'
              label={t('accessSuite:rbac:changePasswordCurrent')}
              labelAside={
                <Button
                  buttonStyle='none'
                  className='access-account-password-forgot'
                  disabled={forgotBusy}
                  margin={false}
                  onClick={() => openModal(forgotModalSlug)}
                  size='small'
                  type='button'
                >
                  {t('accessSuite:rbac:changePasswordForgotLink')}
                </Button>
              }
              name='current-password'
              revealHide={revealHide}
              revealShow={revealShow}
            />
            <AccountPasswordInput
              autoComplete='new-password'
              label={t('accessSuite:rbac:changePasswordNew')}
              name='new-password'
              revealHide={revealHide}
              revealShow={revealShow}
            />
            <AccountPasswordInput
              autoComplete='new-password'
              label={t('accessSuite:rbac:changePasswordConfirm')}
              name='confirm-password'
              revealHide={revealHide}
              revealShow={revealShow}
            />
          </div>
          <div className='form-submit'>
            <Button buttonStyle='primary' disabled={pending} size='large' type='submit'>
              {pending
                ? t('accessSuite:rbac:changePasswordSubmitting')
                : t('accessSuite:rbac:changePasswordSubmit')}
            </Button>
          </div>
        </form>
      </Drawer>
      <ConfirmationModal
        body={forgotConfirmBody}
        cancelLabel={t('general:cancel')}
        confirmLabel={t('accessSuite:rbac:sendResetPassword')}
        confirmingLabel={t('accessSuite:rbac:sendResetPasswordSending')}
        heading={t('accessSuite:rbac:sendResetPasswordConfirmHeading')}
        modalSlug={forgotModalSlug}
        onConfirm={onConfirmForgot}
      />
    </>
  )
}
