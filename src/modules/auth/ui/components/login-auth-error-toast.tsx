'use client'

import { toast } from '@payloadcms/ui'
import { useEffect, useRef } from 'react'
import type { LoginAuthErrorCode } from '../../../../better-auth/auth-login-errors'

type Props = {
  authError?: LoginAuthErrorCode | null
  message: string
}

/** One-shot toast after a rejected sign-in redirect with `?error=` or `?authError=` on admin login. */
export function LoginAuthErrorToast({ authError, message }: Props) {
  const shown = useRef(false)

  useEffect(() => {
    if (!authError || shown.current) return
    shown.current = true
    queueMicrotask(() => toast.error(message))

    const url = new URL(window.location.href)
    url.searchParams.delete('error')
    url.searchParams.delete('error_description')
    url.searchParams.delete('authError')
    const next = `${url.pathname}${url.search}${url.hash}`
    window.history.replaceState({}, '', next)
  }, [authError, message])

  return null
}
