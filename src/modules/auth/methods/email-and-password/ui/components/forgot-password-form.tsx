'use client'

import { Button, toast } from '@payloadcms/ui'
import { type FormEvent, useCallback, useState } from 'react'
import { HttpJsonError, postJson } from '../../../../../../shared/http/json-fetch'
import { API_PATH } from '../../../../../../shared/paths/api-paths'
import { formValidation } from '../../../../../../shared/ui/form-validation'
import { GuestPage } from '../../../../../../shared/ui/guest/guest-page'
import { guestForm } from '../../../../../../shared/ui/guest/guest-payload-form'

type Props = {
  loginHref: string
  labels: {
    title: string
    successTitle: string
    backToLogin: string
    email: string
    submit: string
    submitting: string
    success: string
    rateLimited: string
    error: string
  }
}

export function ForgotPasswordForm({ labels, loginHref }: Props) {
  const [pending, setPending] = useState(false)
  const [sent, setSent] = useState(false)

  const onSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      setPending(true)
      const email = String(new FormData(event.currentTarget).get('email') ?? '')
      try {
        await postJson(API_PATH.users.requestPasswordEmail, { email })
        toast.success(labels.successTitle)
        setSent(true)
      } catch (error) {
        toast.error(
          error instanceof HttpJsonError && error.status === 429 ? labels.rateLimited : labels.error
        )
      } finally {
        setPending(false)
      }
    },
    [labels.error, labels.successTitle, labels.rateLimited]
  )

  const back = <GuestPage.Back href={loginHref}>{labels.backToLogin}</GuestPage.Back>

  if (sent) {
    return (
      <GuestPage>
        <GuestPage.Header>
          <GuestPage.Title>{labels.title}</GuestPage.Title>
          <GuestPage.Description role='status'>{labels.success}</GuestPage.Description>
        </GuestPage.Header>
        {back}
      </GuestPage>
    )
  }

  return (
    <GuestPage>
      <GuestPage.Header>
        <GuestPage.Title>{labels.title}</GuestPage.Title>
      </GuestPage.Header>
      <GuestPage.Content>
        <form {...formValidation} className={guestForm} onSubmit={(e) => void onSubmit(e)}>
          <div className='login__form__inputWrap'>
            <div className='field-type email'>
              <label className='field-label' htmlFor='field-forgot-email'>
                {labels.email}
              </label>
              <div className='field-type__wrap'>
                <input
                  autoComplete='email'
                  id='field-forgot-email'
                  name='email'
                  required
                  type='email'
                />
              </div>
            </div>
          </div>
          <div className='form-submit'>
            <Button
              buttonStyle='primary'
              disabled={pending}
              margin={false}
              size='large'
              type='submit'
            >
              {pending ? labels.submitting : labels.submit}
            </Button>
          </div>
        </form>
      </GuestPage.Content>
      {back}
    </GuestPage>
  )
}
