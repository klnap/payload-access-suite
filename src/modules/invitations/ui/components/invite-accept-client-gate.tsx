'use client'

import { toast } from '@payloadcms/ui'
import { useEffect, useRef, useState } from 'react'
import { HttpJsonError, postJson } from '../../../../shared/http/json-fetch'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { API_PATH } from '../../../../shared/paths/api-paths'
import { GuestPage } from '../../../../shared/ui/guest/guest-page'
import {
  clearInviteAccepted,
  readInviteAccepted,
  readInviteTokenFromQuery,
} from '../hooks/invite-accept-token-storage'
import { InviteAcceptForm, type InviteAcceptFormProps } from './invite-accept-form'
import { adminLoginPath, InviteAcceptInvalidPanel } from './invite-accept-invalid-panel'

function InviteAcceptValidatingPanel() {
  const { t } = useAccessSuiteTranslation()
  return (
    <GuestPage>
      <GuestPage.Header>
        <GuestPage.Title>{t('accessSuite:rbac:adminViewTitleInviteAccept')}</GuestPage.Title>
        <GuestPage.Description role='status' aria-live='polite'>
          {t('accessSuite:views:inviteAccept:checking')}
        </GuestPage.Description>
      </GuestPage.Header>
    </GuestPage>
  )
}

function InviteAcceptValidationFailedPanel({ onRetry }: { onRetry: () => void }) {
  const { t } = useAccessSuiteTranslation()
  return (
    <GuestPage>
      <GuestPage.Header>
        <GuestPage.Title>{t('accessSuite:rbac:adminViewTitleInviteAccept')}</GuestPage.Title>
      </GuestPage.Header>
      <GuestPage.Content>
        <button
          className='btn btn--style-primary btn--size-large w-full'
          onClick={onRetry}
          type='button'
        >
          {t('accessSuite:views:inviteAccept:retry')}
        </button>
      </GuestPage.Content>
    </GuestPage>
  )
}

function InviteAcceptCompletedPanel({ adminRoute }: { adminRoute: string }) {
  const { t } = useAccessSuiteTranslation()
  const loginPath = adminLoginPath(adminRoute)
  return (
    <GuestPage>
      <GuestPage.Header>
        <GuestPage.Title>{t('accessSuite:views:inviteAccept:completedTitle')}</GuestPage.Title>
        <GuestPage.Description>
          {t('accessSuite:views:inviteAccept:completedDescription')}
        </GuestPage.Description>
      </GuestPage.Header>
      <GuestPage.Content>
        <a className='btn btn--style-primary btn--size-large w-full' href={loginPath}>
          {t('accessSuite:views:inviteAccept:signIn')}
        </a>
      </GuestPage.Content>
    </GuestPage>
  )
}

type GateProps = Omit<InviteAcceptFormProps, 'token' | 'email' | 'invitationId'>

/** Keep the invitation token only in component memory after URL cleanup. */
export function InviteAcceptClientGate(props: GateProps) {
  const { t } = useAccessSuiteTranslation()
  const [session, setSession] = useState<{
    invitationId: string
    token: string
    email: string
  } | null>(null)
  const [accepted, setAccepted] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const [validationFailed, setValidationFailed] = useState(false)
  const [ready, setReady] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const tokenRef = useRef<string | null>(null)

  useEffect(() => {
    let cancelled = false
    if (attempt > 0) {
      setReady(false)
      setInvalid(false)
      setValidationFailed(false)
    }
    const token = tokenRef.current ?? readInviteTokenFromQuery(window.location.search)
    tokenRef.current = token
    if (window.location.search || window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname)
    }
    setAccepted(readInviteAccepted())
    if (!token) {
      setReady(true)
      return () => {
        cancelled = true
      }
    }

    void postJson<{ invitationId: string; email: string }>(API_PATH.invitations.validate, {
      token,
    })
      .then((result) => {
        if (cancelled) return
        const next = { invitationId: result.invitationId, token, email: result.email }
        clearInviteAccepted()
        setSession(next)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        clearInviteAccepted()
        if (error instanceof HttpJsonError && error.status === 400) {
          setInvalid(true)
        } else {
          toast.error(t('accessSuite:views:inviteAccept:validationFailed'))
          setValidationFailed(true)
        }
      })
      .finally(() => {
        if (!cancelled) setReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [attempt, t])

  if (!ready) return <InviteAcceptValidatingPanel />
  if (validationFailed) {
    return <InviteAcceptValidationFailedPanel onRetry={() => setAttempt((value) => value + 1)} />
  }
  if (invalid) return <InviteAcceptInvalidPanel adminRoute={props.adminRoute} />
  if (!session?.token) {
    return accepted ? (
      <InviteAcceptCompletedPanel adminRoute={props.adminRoute} />
    ) : (
      <InviteAcceptInvalidPanel adminRoute={props.adminRoute} />
    )
  }

  return (
    <InviteAcceptForm
      {...props}
      email={session.email}
      invitationId={session.invitationId}
      token={session.token}
    />
  )
}
