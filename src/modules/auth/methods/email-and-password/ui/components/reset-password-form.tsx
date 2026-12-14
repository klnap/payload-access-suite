'use client'

import { Button, toast } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import { type FormEvent, useCallback, useState } from 'react'
import { HttpJsonError, postAuthJson } from '../../../../../../shared/http/json-fetch'
import { ACCESS_SUITE_AUTH_ROUTES } from '../../../../../../shared/paths/auth-routes'
import { GuestPage } from '../../../../../../shared/ui/guest/guest-page'
import { guestForm, guestFormInputWrap } from '../../../../../../shared/ui/guest/guest-payload-form'
import { PasswordField } from './password-field'
import { classifyPasswordResetFailure } from './password-reset-errors'

type PasswordTokenFlow = 'reset' | 'set'

export type ResetPasswordFormProps = {
  token: string
  flow?: PasswordTokenFlow
  adminRoute: string
  loginRoute: string
  labels: {
    password: string
    confirmPassword: string
    submit: string
    passwordMismatch: string
    linkUnavailable: string
    passwordPolicy: string
    passwordTooLong: string
    rateLimited: string
    requestFailed: string
    submitting: string
    success: string
    backToLogin: string
    revealShow: string
    revealHide: string
  }
}

export function ResetPasswordForm({
  token,
  flow = 'reset',
  adminRoute,
  loginRoute,
  labels,
}: ResetPasswordFormProps) {
  const [pending, setPending] = useState(false)
  const [linkUnavailable, setLinkUnavailable] = useState(false)
  const [done, setDone] = useState(false)
  const loginHref = formatAdminURL({
    adminRoute: adminRoute as `/${string}`,
    path: loginRoute as `/${string}`,
  })

  const onSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      const form = event.currentTarget
      const password = String(new FormData(form).get('password') ?? '')
      const confirm = String(new FormData(form).get('confirm-password') ?? '')
      if (password !== confirm) {
        toast.error(labels.passwordMismatch)
        return
      }
      setLinkUnavailable(false)
      setPending(true)
      try {
        const path =
          flow === 'set'
            ? ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.setPassword
            : ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.resetPassword
        await postAuthJson(path, { newPassword: password, token })
        setDone(true)
      } catch (err) {
        const failure = classifyPasswordResetFailure(
          err instanceof HttpJsonError ? err.code : undefined
        )
        if (failure === 'invalid-token') {
          setLinkUnavailable(true)
        } else if (failure === 'password-policy') {
          toast.error(labels.passwordPolicy)
        } else if (failure === 'password-too-long') {
          toast.error(labels.passwordTooLong)
        } else if (failure === 'rate-limit') {
          toast.error(labels.rateLimited)
        } else {
          toast.error(labels.requestFailed)
        }
      } finally {
        setPending(false)
      }
    },
    [
      flow,
      labels.passwordMismatch,
      labels.passwordPolicy,
      labels.passwordTooLong,
      labels.rateLimited,
      labels.requestFailed,
      token,
    ]
  )

  if (done) {
    return (
      <div className='access-guest-status'>
        <p className='access-guest-page__description' role='status'>
          {labels.success}
        </p>
        <GuestPage.Back href={loginHref}>{labels.backToLogin}</GuestPage.Back>
      </div>
    )
  }

  if (linkUnavailable) {
    return (
      <div className='access-guest-status'>
        <p className='access-guest-page__description' role='alert'>
          {labels.linkUnavailable}
        </p>
        <GuestPage.Back href={loginHref}>{labels.backToLogin}</GuestPage.Back>
      </div>
    )
  }

  return (
    <form className={guestForm} onSubmit={(e) => void onSubmit(e)}>
      <div className={guestFormInputWrap}>
        <PasswordField
          autoComplete='new-password'
          helper={labels.passwordPolicy}
          id='field-reset-password'
          label={labels.password}
          name='password'
          revealHide={labels.revealHide}
          revealShow={labels.revealShow}
        />
        <PasswordField
          autoComplete='new-password'
          id='field-reset-confirm'
          label={labels.confirmPassword}
          name='confirm-password'
          revealHide={labels.revealHide}
          revealShow={labels.revealShow}
        />
      </div>
      <div className='form-submit'>
        <span className='access-guest-sr-only' role='status'>
          {pending ? labels.submitting : ''}
        </span>
        <Button buttonStyle='primary' disabled={pending} margin={false} size='large' type='submit'>
          {pending ? labels.submitting : labels.submit}
        </Button>
      </div>
    </form>
  )
}
