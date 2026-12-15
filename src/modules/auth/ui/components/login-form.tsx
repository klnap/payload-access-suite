'use client'

import { Button } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import { useSyncExternalStore } from 'react'
import { formValidation } from '../../../../shared/ui/form-validation'
import { GuestAuthLink } from '../../../../shared/ui/guest/guest-page-back'
import { guestForm, guestFormInputWrap } from '../../../../shared/ui/guest/guest-payload-form'
import { LoginEmailOtpStep } from '../../methods/email-and-password/ui/components/login-email-otp-step'
import { PasswordField } from '../../methods/email-and-password/ui/components/password-field'
import type { LoginViewLabels } from '../hooks/get-login-labels'
import { useLoginForm } from '../hooks/use-login-form'

const subscribe = () => () => {}

type Props = {
  emailAndPassword: boolean
  loginOtp: boolean
  redirectTo: string
  adminRoute: string
  forgotRoute?: string
  labels: LoginViewLabels
  pendingLoginOtp?: boolean
}

/** Payload supplies the layout and notifications. Better Auth handles the guest submission. */
export function LoginForm({
  emailAndPassword,
  loginOtp,
  redirectTo,
  adminRoute,
  forgotRoute,
  labels,
  pendingLoginOtp,
}: Props) {
  const interactive = useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  )
  const { pending, otpStepActive, otpEmail, clearOtpStep, onSubmit } = useLoginForm({
    loginOtp,
    redirectTo,
    unauthorizedMessage: labels.unauthorized,
    pendingLoginOtp,
  })

  const forgotHref = forgotRoute
    ? formatAdminURL({
        // SAFETY: Admin route is server configuration and always uses Payload's slash-prefixed route format.
        adminRoute: adminRoute as `/${string}`,
        // SAFETY: Forgot route is declared as a slash-prefixed route in Payload's config type.
        path: forgotRoute as `/${string}`,
      })
    : undefined

  if (otpStepActive) {
    return (
      <LoginEmailOtpStep
        email={otpEmail}
        disabled={!interactive || pending}
        labels={{
          title: labels.otpTitle,
          description: labels.otpDescription,
          codeAriaLabel: labels.otpCode,
          digitAriaLabel: (current, total) =>
            labels.otpDigitLabel
              .replace('__CURRENT__', String(current))
              .replace('__TOTAL__', String(total)),
          verify: labels.otpVerify,
          invalid: labels.otpInvalid,
          sendFailed: labels.otpSendFailed,
          back: labels.otpBack,
          resend: labels.otpResend,
          resendWait: labels.otpResendWait,
        }}
        onBack={clearOtpStep}
        redirectTo={redirectTo}
      />
    )
  }

  if (!emailAndPassword) return null

  return (
    <form
      {...formValidation}
      className={guestForm}
      method='post'
      onSubmit={(e) => void onSubmit(e)}
    >
      <div className={guestFormInputWrap}>
        <div className='field-type email'>
          <label className='field-label' htmlFor='field-email'>
            {labels.email}
          </label>
          <div className='field-type__wrap'>
            <input autoComplete='username' id='field-email' name='email' required type='email' />
          </div>
        </div>
        <PasswordField
          autoComplete='current-password'
          id='field-password'
          label={labels.password}
          name='password'
          revealHide={labels.revealHide}
          revealShow={labels.revealShow}
        />
      </div>
      {forgotHref ? (
        <GuestAuthLink className='access-guest-field-recovery' href={forgotHref}>
          {labels.forgotPassword}
        </GuestAuthLink>
      ) : null}
      <div className='form-submit'>
        <Button
          buttonStyle='primary'
          disabled={!interactive || pending}
          margin={false}
          size='large'
          type='submit'
        >
          {pending ? labels.loggingIn : labels.login}
        </Button>
      </div>
    </form>
  )
}
