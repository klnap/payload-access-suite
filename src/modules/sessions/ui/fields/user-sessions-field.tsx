'use client'

import { useConfig, useDocumentInfo } from '@payloadcms/ui'
import { useEffect, useState } from 'react'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { API_PATH } from '../../../../shared/paths/api-paths'
import type { SessionView } from '../../domain/session-view'
import { SessionsPanel } from '../components/sessions-panel'

export function UserSessionsField() {
  const { id, docPermissions } = useDocumentInfo()
  if (id == null || !docPermissions?.read) return null
  return <UserSessions canRevoke={Boolean(docPermissions.update)} key={id} userId={String(id)} />
}

// The server-rendered edit form does not reliably include virtual afterRead fields.
// Load the selected user through the same authorized endpoint on each tab visit.
function UserSessions({ canRevoke, userId }: { canRevoke: boolean; userId: string }) {
  const { config } = useConfig()
  const { t } = useAccessSuiteTranslation()
  const [sessions, setSessions] = useState<SessionView[] | 'error' | 'forbidden' | null>(null)
  const api = config.routes.api.replace(/\/$/, '')

  useEffect(() => {
    if (sessions !== null) return
    const controller = new AbortController()
    const { signal } = controller
    const load = async () => {
      try {
        const response = await fetch(
          `${api}${API_PATH.users.sessions}?userId=${encodeURIComponent(userId)}`,
          { signal, cache: 'no-store' }
        )
        if (response.status === 403) {
          if (!signal.aborted) setSessions('forbidden')
          return
        }
        const data = response.ok ? await response.json() : null
        if (!signal.aborted) setSessions(Array.isArray(data?.sessions) ? data.sessions : 'error')
      } catch {
        if (!signal.aborted) setSessions('error')
      }
    }
    void load()
    return () => controller.abort()
  }, [api, sessions, userId])

  if (sessions === 'forbidden')
    return <p role='status'>{t('accessSuite:views:login:accessDenied')}</p>
  if (!sessions) return <p role='status'>{t('accessSuite:rbac:sessionsLoading')}</p>
  return (
    <div className='field-type'>
      <SessionsPanel
        canRevoke={canRevoke}
        loadError={sessions === 'error'}
        onRefresh={() => setSessions(null)}
        sessions={sessions === 'error' ? [] : sessions}
        targetUserId={userId}
      />
    </div>
  )
}
