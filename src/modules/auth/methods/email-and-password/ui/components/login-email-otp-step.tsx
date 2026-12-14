'use client'

import { Button, toast } from '@payloadcms/ui'
import { type SubmitEvent, useCallback, useEffect, useRef, useState } from 'react'
import { GuestPage } from '../../../../../../shared/ui/guest/guest-page'
import { guestForm, guestFormInputWrap } from '../../../../../../shared/ui/guest/guest-payload-form'
import { LOGIN_OTP_LENGTH } from '../../config/login-otp.config'
import { sendLoginOtp, verifyLoginOtp } from '../login-otp-api'
import { OtpCodeField } from './otp-code-field'

const RESEND_COOLDOWN_SEC = 30

type Props = {
  redirectTo: string
  /** True right after password sign-in issued the challenge: send the first code on mount. */
  autoSend?: boolean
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
  onPendingChange?: (pending: boolean) => void
}

export function LoginEmailOtpStep({
  redirectTo,
  autoSend,
  disabled,
  labels,
  onBack,
  onPendingChange,
}: Props) {
  const [code, setCode] = useState('')
  const autoSendAttempted = useRef(false)
  const [resendIn, setResendIn] = useState(RESEND_COOLDOWN_SEC)

  const sendOtp = useCallback(async () => {
    onPendingChange?.(true)
    try {
      const ok = await sendLoginOtp()
      if (!ok) {
        toast.error(labels.sendFailed)
        return false
      }
      setResendIn(RESEND_COOLDOWN_SEC)
      return true
    } catch {
      toast.error(labels.sendFailed)
      return false
    } finally {
      onPendingChange?.(false)
    }
  }, [labels.sendFailed, onPendingChange])

  useEffect(() => {
    if (!autoSend || autoSendAttempted.current) return
    autoSendAttempted.current = true
    void sendOtp()
  }, [autoSend, sendOtp])

  useEffect(() => {
    if (resendIn <= 0) return
    const timer = window.setInterval(() => {
      setResendIn((s) => (s > 0 ? s - 1 : 0))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [resendIn])

  const onSubmit = useCallback(
    async (event: SubmitEvent<HTMLFormElement>) => {
      event.preventDefault()
      if (disabled || code.trim().length < LOGIN_OTP_LENGTH) return
      onPendingChange?.(true)
      try {
        const ok = await verifyLoginOtp(code.trim())
        if (!ok) {
          toast.error(labels.invalid)
          return
        }
        window.location.assign(redirectTo)
      } catch {
        toast.error(labels.invalid)
      } finally {
        onPendingChange?.(false)
      }
    },
    [code, disabled, labels.invalid, onPendingChange, redirectTo]
  )

  return (
    <GuestPage>
      <GuestPage.Header>
        <GuestPage.Title>{labels.title}</GuestPage.Title>
        <GuestPage.Description>{labels.description}</GuestPage.Description>
      </GuestPage.Header>
      <GuestPage.Content>
        <form className={guestForm} method='post' onSubmit={(e) => void onSubmit(e)}>
          <div className={guestFormInputWrap}>
            <div className='field-type'>
              <span className='field-label' id='access-otp-label'>
                {labels.codeAriaLabel}
              </span>
              <OtpCodeField
                codeAriaLabel={labels.codeAriaLabel}
                digitAriaLabel={labels.digitAriaLabel}
                disabled={disabled}
                labelledBy='access-otp-label'
                onValueChange={setCode}
                value={code}
              />
            </div>
          </div>
          <div className='access-guest-actions'>
            <div className='form-submit'>
              <Button
                buttonStyle='primary'
                disabled={disabled || code.length < LOGIN_OTP_LENGTH}
                margin={false}
                size='large'
                type='submit'
              >
                {labels.verify}
              </Button>
            </div>
            <div className='access-otp-resend'>
              {resendIn > 0 ? (
                <span className='access-otp-resend-label'>
                  {labels.resendWait.replace('__SECONDS__', String(resendIn))}
                </span>
              ) : (
                <Button
                  buttonStyle='none'
                  className='access-otp-resend-action'
                  disabled={disabled}
                  margin={false}
                  onClick={() => void sendOtp()}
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
      <GuestPage.Back disabled={disabled} onClick={onBack}>
        {labels.back}
      </GuestPage.Back>
    </GuestPage>
  )
}
