'use client'

import { toast } from '@payloadcms/ui'
import { type FormEvent, useCallback, useRef, useState } from 'react'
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
  const [pending, setPending] = useState(false)
  const [otpStepActive, setOtpStepActive] = useState(() => loginOtp && pendingLoginOtp)
  // True only right after a password sign-in issued a new challenge. The step sends the first code then.
  const [otpSendOnMount, setOtpSendOnMount] = useState(false)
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
        if (result === 'error') {
          toast.error(unauthorizedMessage)
          return
        }
        if (loginOtp && result === 'two-factor') {
          setOtpSendOnMount(true)
          setOtpStepActive(true)
          return
        }
        window.location.assign(redirectTo)
      } finally {
        submitInFlight.current = false
        setPending(false)
      }
    },
    [loginOtp, redirectTo, unauthorizedMessage]
  )

  const clearOtpStep = useCallback(() => {
    setOtpSendOnMount(false)
    setOtpStepActive(false)
  }, [])

  return {
    pending,
    setPending,
    otpStepActive,
    otpSendOnMount,
    clearOtpStep,
    onSubmit,
  }
}
