'use client'

import { formatAdminURL } from 'payload/shared'
import { useEffect, useRef, useState } from 'react'
import { GuestPage } from '../../../../../../shared/ui/guest/guest-page'
import { readPasswordTokenFromQuery } from '../hooks/password-token-from-query'
import { ResetPasswordForm, type ResetPasswordFormProps } from './reset-password-form'

type Props = Omit<ResetPasswordFormProps, 'token'> & {
  labels: ResetPasswordFormProps['labels'] & { error: string }
}

/** Reads `token` from the `?token=` query of a payload-access-suite reset or set-password email link. */
export function ResetPasswordTokenFromQuery(props: Props) {
  const [token, setToken] = useState<string | null | undefined>(undefined)
  const tokenRef = useRef<string | null | undefined>(undefined)

  useEffect(() => {
    // StrictMode runs effects twice; the second run sees the already-stripped URL.
    const value = tokenRef.current ?? readPasswordTokenFromQuery(window.location.search)
    tokenRef.current = value
    if (window.location.search || window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname)
    }
    setToken(value)
  }, [])

  if (token === undefined) return null

  const loginHref = formatAdminURL({
    adminRoute: props.adminRoute as `/${string}`,
    path: props.loginRoute as `/${string}`,
  })

  return (
    <>
      {/* React 19 hoists this into <head>: the token-bearing page must not leak it via Referer. */}
      <meta content='no-referrer' name='referrer' />
      {token ? (
        <ResetPasswordForm {...props} token={token} />
      ) : (
        <div className='access-guest-status'>
          <p className='access-guest-page__description' role='alert'>
            {props.labels.error}
          </p>
          <GuestPage.Back href={loginHref}>{props.labels.backToLogin}</GuestPage.Back>
        </div>
      )}
    </>
  )
}
