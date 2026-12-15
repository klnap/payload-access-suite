'use client'

import { Button, ConfirmationModal, Pill, toast, useConfig, useModal } from '@payloadcms/ui'
import { useRouter } from 'next/navigation'
import { formatAdminURL } from 'payload/shared'
import { useEffect, useId, useState } from 'react'
import { postAuthJson, postJson } from '../../../../shared/http/json-fetch'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { API_PATH } from '../../../../shared/paths/api-paths'
import { ACCESS_SUITE_AUTH_ROUTES } from '../../../../shared/paths/auth-routes'
import { redirectAfterAuth } from '../../../../shared/ui/auth-redirect'
import type { SessionView } from '../../domain/session-view'
import { DeviceIcon, formatDate, formatRelative } from './session-presentation'

type Props = {
  sessions: SessionView[]
  targetUserId?: string
  /** Self-service account tab — no duplicate page title. */
  embedded?: boolean
  /** Admin read-only: list sessions without revoke. */
  canRevoke?: boolean
  loadError?: boolean
  onRefresh?: () => void
}

function SessionMeta({
  label,
  value,
  dateTime,
  locale,
  mounted,
}: {
  label: string
  value: string
  dateTime?: string
  locale?: string
  mounted: boolean
}) {
  return (
    <div className='access-session-row__meta'>
      <dt>{label}</dt>
      <dd>
        {dateTime ? (
          <time dateTime={dateTime} title={mounted ? formatDate(dateTime, locale) : undefined}>
            {value}
          </time>
        ) : (
          value
        )}
      </dd>
    </div>
  )
}

export function SessionsPanel({
  sessions,
  targetUserId,
  embedded = false,
  canRevoke = true,
  loadError = false,
  onRefresh,
}: Props) {
  const { t, i18n } = useAccessSuiteTranslation()
  const { config } = useConfig()
  const router = useRouter()
  const refresh = onRefresh ?? (() => router.refresh())
  const { openModal } = useModal()
  const modalSlug = `access-session-revoke-${useId()}`
  const [selected, setSelected] = useState<SessionView | null>(null)
  const [revoking, setRevoking] = useState<Set<string>>(() => new Set())
  const [mounted, setMounted] = useState(false)
  const locale = i18n?.language

  useEffect(() => setMounted(true), [])

  const loadFailure = loadError ? t('accessSuite:rbac:sessionsLoadFailed') : null
  useEffect(() => {
    if (loadFailure) queueMicrotask(() => toast.error(loadFailure, { id: modalSlug }))
  }, [loadFailure, modalSlug])

  const revoke = async (session: SessionView) => {
    if (revoking.has(session.id) || (embedded && session.isCurrent) || !targetUserId) return
    setRevoking((current) => new Set(current).add(session.id))
    try {
      await postJson(API_PATH.sessions.revoke, {
        sessionId: session.id,
        userId: targetUserId,
      })
      setSelected(null)
      if (session.isCurrent) {
        try {
          await postAuthJson(ACCESS_SUITE_AUTH_ROUTES.session.signOut, {})
        } catch {
          // The session is already revoked; always send the current user to login.
        }
        const loginHref = formatAdminURL({
          adminRoute: config.routes.admin,
          path: config.admin.routes.login ?? '/login',
        })
        redirectAfterAuth(loginHref, 'revoked')
        return
      }
      toast.success(t('accessSuite:rbac:sessionRevoked'))
      refresh()
    } catch {
      toast.error(t('accessSuite:rbac:sessionRevokeFailed'))
    } finally {
      setRevoking((current) => {
        const next = new Set(current)
        next.delete(session.id)
        return next
      })
    }
  }

  const requestRevoke = (session: SessionView) => {
    if (embedded && session.isCurrent) return
    if (!targetUserId || !canRevoke) return
    setSelected(session)
    openModal(modalSlug)
  }

  return (
    <section className='access-sessions-panel'>
      {!embedded ? (
        <header className='access-sessions-panel__header'>
          <div className='access-sessions-panel__title-line'>
            <h2>{t('accessSuite:rbac:sessionsTitle')}</h2>
            {!loadError ? (
              <span
                aria-label={
                  sessions.length === 1
                    ? t('accessSuite:rbac:sessionCountOne')
                    : t('accessSuite:rbac:sessionCount', { count: sessions.length })
                }
                className='access-sessions-panel__count'
              >
                {sessions.length}
              </span>
            ) : null}
          </div>
        </header>
      ) : null}

      {loadError ? (
        <div className='access-sessions-panel__feedback'>
          <Button buttonStyle='secondary' onClick={refresh} size='small' type='button'>
            {t('accessSuite:rbac:sessionsRetry')}
          </Button>
        </div>
      ) : sessions.length === 0 ? (
        <div className='access-sessions-panel__empty' role='status'>
          <h3>{t('accessSuite:rbac:sessionsEmpty')}</h3>
        </div>
      ) : (
        <ul
          aria-label={t('accessSuite:rbac:sessionsTitle')}
          className='access-sessions-panel__list'
        >
          {sessions.map((session) => {
            const busy = revoking.has(session.id)
            const browser =
              session.browserLabel && session.browserLabel !== 'Unknown browser'
                ? session.browserLabel
                : t('accessSuite:rbac:sessionUnknownBrowser')
            const os =
              session.osLabel && session.osLabel !== 'Unknown OS'
                ? session.osLabel
                : t('accessSuite:rbac:sessionUnknownOS')
            const device =
              session.deviceLabel && session.deviceLabel !== 'Unknown device'
                ? session.deviceLabel
                : t('accessSuite:rbac:sessionUnknownDevice')
            const primary = [browser, os].filter(Boolean).join(' · ')
            const ip = session.ipAddress ?? t('accessSuite:rbac:sessionIpUnavailable')
            return (
              <li aria-busy={busy} className='access-session-row' key={session.id}>
                <div className='access-session-row__identity'>
                  <DeviceIcon device={session.deviceLabel} />
                  <div className='access-session-row__device'>
                    <div className='access-session-row__primary-line'>
                      <span className='access-session-row__primary'>{primary || device}</span>
                      {session.isCurrent ? (
                        <Pill
                          className='access-session-row__current'
                          pillStyle='light-gray'
                          size='small'
                        >
                          {t('accessSuite:rbac:sessionCurrent')}
                        </Pill>
                      ) : null}
                    </div>
                    <span className='access-session-row__secondary'>
                      {device} · {ip}
                    </span>
                  </div>
                </div>
                <dl className='access-session-row__timestamps'>
                  <SessionMeta
                    dateTime={session.updatedAt}
                    label={t('accessSuite:rbac:sessionLastActive')}
                    locale={locale}
                    mounted={mounted}
                    value={mounted ? formatRelative(session.updatedAt, locale) : '—'}
                  />
                  <SessionMeta
                    dateTime={session.createdAt}
                    label={t('accessSuite:rbac:sessionSignedIn')}
                    locale={locale}
                    mounted={mounted}
                    value={mounted ? formatDate(session.createdAt, locale) : '—'}
                  />
                </dl>
                {canRevoke && targetUserId && (!embedded || !session.isCurrent) ? (
                  <div className='access-session-row__action'>
                    <Button
                      buttonStyle='error'
                      className='access-session-row__revoke'
                      disabled={busy}
                      onClick={() => requestRevoke(session)}
                      size='small'
                      type='button'
                    >
                      {busy
                        ? t('accessSuite:rbac:sessionRevoking')
                        : t('accessSuite:rbac:sessionRevoke')}
                    </Button>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}

      <ConfirmationModal
        body={
          selected?.isCurrent
            ? t('accessSuite:rbac:sessionRevokeCurrentConfirmBody')
            : t('accessSuite:rbac:sessionRevokeConfirmBody')
        }
        cancelLabel={t('general:cancel')}
        confirmLabel={t('accessSuite:rbac:sessionRevoke')}
        confirmingLabel={t('accessSuite:rbac:sessionRevoking')}
        heading={t('accessSuite:rbac:sessionRevokeConfirmHeading')}
        modalSlug={modalSlug}
        onCancel={() => setSelected(null)}
        onConfirm={() => (selected ? revoke(selected) : undefined)}
      />
    </section>
  )
}
