'use client'

import { toast } from '@payloadcms/ui'
import { type FormEvent, useCallback, useRef, useState } from 'react'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { redirectAfterAuth } from '../../../../shared/ui/auth-redirect'
import { markInvalid } from '../../../../shared/ui/form-validation'
import { requestEmailSignIn } from '../client/email-sign-in'

type UseLoginFormArgs = {
  loginOtp: boolean
  redirectTo: string
  unauthorizedMessage: string
  /** Server saw `two_factor` cookie — resume OTP step after refresh. */
  pendingLoginOtp?: boolean
}

export function useLoginForm({
  loginOtp,
  redirectTo,
  unauthorizedMessage,
  pendingLoginOtp = false,
}: UseLoginFormArgs) {
  const { t } = useAccessSuiteTranslation()
  const [pending, setPending] = useState(false)
  const [otpStepActive, setOtpStepActive] = useState(() => loginOtp && pendingLoginOtp)
  // True only right after a password sign-in issued a new challenge. The step sends the first code then.
  const [otpEmail, setOtpEmail] = useState<string>()
  const submitInFlight = useRef(false)

  const onSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      if (submitInFlight.current) return
      submitInFlight.current = true
      setPending(true)
      const form = event.currentTarget
      const emailValue = String(new FormData(form).get('email') ?? '')
      const password = String(new FormData(form).get('password') ?? '')
      try {
        const result = await requestEmailSignIn({
          email: emailValue,
          password,
          loginOtp,
          redirectTo,
        })
        if (result === 'failed' || result === 'limited') {
          toast.error(
            result === 'limited'
              ? t('accessSuite:views:common:rateLimited')
              : t('accessSuite:views:common:genericError')
          )
          return
        }
        if (result === 'error') {
          markInvalid(form, 'password')
          toast.error(unauthorizedMessage)
          return
        }
        if (loginOtp && result === 'two-factor') {
          setOtpEmail(emailValue.trim())
          setOtpStepActive(true)
          return
        }
        redirectAfterAuth(redirectTo, 'signed-in')
      } finally {
        submitInFlight.current = false
        setPending(false)
      }
    },
    [loginOtp, redirectTo, unauthorizedMessage, t]
  )

  const clearOtpStep = useCallback(() => {
    setOtpEmail(undefined)
    setOtpStepActive(false)
  }, [])

  return {
    pending,
    otpStepActive,
    otpEmail,
    clearOtpStep,
    onSubmit,
  }
}
