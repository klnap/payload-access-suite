'use client'

import { Button, toast } from '@payloadcms/ui'
import { type SubmitEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useAccessSuiteTranslation } from '../../../../../../shared/i18n/use-access-suite-translation'
import { redirectAfterAuth } from '../../../../../../shared/ui/auth-redirect'
import { GuestPage } from '../../../../../../shared/ui/guest/guest-page'
import { guestForm, guestFormInputWrap } from '../../../../../../shared/ui/guest/guest-payload-form'
import { LOGIN_OTP_LENGTH } from '../../config/login-otp.config'
import { sendLoginOtp, verifyLoginOtp } from '../login-otp-api'
import { useOtpResend } from '../use-otp-resend'
import { OtpCodeField } from './otp-code-field'

type Props = {
  redirectTo: string
  email?: string
  disabled?: boolean
  labels: {
    title: string
    description: string
    codeAriaLabel: string
    digitAriaLabel: (current: number, total: number) => string
    verify: string
    invalid: string
    sendFailed: string
    back: string
    resend: string
    resendWait: string
  }
  onBack: () => void
}

export function LoginEmailOtpStep({ redirectTo, email, disabled, labels, onBack }: Props) {
  const { t } = useAccessSuiteTranslation()
  const [code, setCode] = useState('')
  const [feedback, setFeedback] = useState<
    | 'invalid'
    | 'expired'
    | 'rejected'
    | 'sendFailed'
    | 'resendFailed'
    | 'resent'
    | 'sendLimited'
    | 'challengeEnded'
    | 'verifyLimited'
  >()
  const codeInvalid = feedback === 'invalid' || feedback === 'expired'
  const [pending, setPending] = useState<'send' | 'verify' | null>(email ? 'send' : null)
  const inFlight = useRef(false)
  const [delivered, setDelivered] = useState(false)
  const autoSendAttempted = useRef(false)
  const { countdown, start } = useOtpResend()
  const busy = disabled || pending !== null
  const ended = feedback === 'challengeEnded'
  const complete = code.length === LOGIN_OTP_LENGTH && /^[0-9]+$/.test(code)

  const sendOtp = useCallback(
    async (initial: boolean) => {
      if (inFlight.current) return
      inFlight.current = true
      setPending('send')
      setFeedback(undefined)
      const result = await sendLoginOtp()
      if (result.ok) {
        start()
        setDelivered(true)
        setCode('')
        if (!initial) setFeedback('resent')
      } else {
        if (result.retryAfter) start(result.retryAfter)
        if (result.reason === 'challengeEnded') setCode('')
        setFeedback(result.reason ?? (initial ? 'sendFailed' : 'resendFailed'))
      }
      inFlight.current = false
      setPending(null)
    },
    [start]
  )

  useEffect(() => {
    if (!email || autoSendAttempted.current) return
    autoSendAttempted.current = true
    void sendOtp(true)
  }, [email, sendOtp])

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || ended || inFlight.current || !complete) return
    inFlight.current = true
    setPending('verify')
    setFeedback(undefined)
    const result = await verifyLoginOtp(code)
    if (result === 'verified') {
      redirectAfterAuth(redirectTo, 'signed-in')
      return
    }
    setFeedback(result)
    if (result !== 'rejected') setCode('')
    inFlight.current = false
    setPending(null)
  }

  const error =
    feedback === 'invalid'
      ? labels.invalid
      : feedback === 'sendFailed'
        ? labels.sendFailed
        : feedback && feedback !== 'resent'
          ? t(`accessSuite:views:otp:${feedback}`)
          : null
  const message = feedback === 'resent' ? t('accessSuite:views:otp:resent') : error
  useEffect(() => {
    if (!message) return
    const notify = feedback === 'resent' ? toast.success : toast.error
    notify(message, { id: 'access-otp' })
  }, [feedback, message])
  const [before, after] =
    email && delivered
      ? t('accessSuite:views:otp:descriptionWithEmail', { email: '__EMAIL__' }).split('__EMAIL__')
      : []

  return (
    <GuestPage className='access-otp'>
      <GuestPage.Header>
        <GuestPage.Title>{labels.title}</GuestPage.Title>
        <GuestPage.Description>
          {email && after !== undefined ? (
            <>
              {before}
              {before?.trim() ? <br /> : null}
              <strong>
                <bdi>{email}</bdi>
              </strong>
              {after}
            </>
          ) : (
            labels.description
          )}
        </GuestPage.Description>
      </GuestPage.Header>
      <GuestPage.Content>
        <form className={guestForm} method='post' onSubmit={(e) => void onSubmit(e)}>
          <div className={guestFormInputWrap}>
            <div className='field-type'>
              <span className='access-guest-sr-only' id='access-otp-label'>
                {labels.codeAriaLabel}
              </span>
              <OtpCodeField
                codeAriaLabel={labels.codeAriaLabel}
                digitAriaLabel={labels.digitAriaLabel}
                disabled={busy || ended}
                labelledBy='access-otp-label'
                invalid={codeInvalid}
                onValueChange={(value) => {
                  setFeedback(undefined)
                  setCode(value)
                }}
                value={code}
              />
            </div>
          </div>
          <span hidden id='access-otp-error'>
            {codeInvalid ? error : null}
          </span>
          <div className='access-guest-actions'>
            <div className='form-submit'>
              <Button
                buttonStyle='primary'
                disabled={busy || ended || !complete}
                margin={false}
                size='large'
                type='submit'
              >
                {pending === 'verify' ? t('accessSuite:views:otp:verifying') : labels.verify}
              </Button>
            </div>
            <div className='access-otp-resend'>
              {ended ? null : countdown ? (
                <span className='access-otp-resend-label'>
                  {labels.resendWait.replace('__SECONDS__', countdown)}
                </span>
              ) : (
                <Button
                  buttonStyle='none'
                  className='access-otp-resend-action'
                  disabled={busy || ended}
                  margin={false}
                  onClick={() => void sendOtp(false)}
                  size='small'
                  type='button'
                >
                  {labels.resend}
                </Button>
              )}
            </div>
          </div>
        </form>
      </GuestPage.Content>
      <GuestPage.Back disabled={busy} onClick={onBack}>
        {labels.back}
      </GuestPage.Back>
    </GuestPage>
  )
}
