'use client'

import { useDocumentInfo, useFormFields } from '@payloadcms/ui'
import type { SessionView } from '../../domain/session-view'
import { SessionsPanel } from '../components/sessions-panel'

function readSessions(raw: unknown): { sessions: SessionView[]; loadError: boolean } {
  if (Array.isArray(raw)) return { sessions: raw as SessionView[], loadError: false }
  if (typeof raw === 'object' && raw !== null && 'status' in raw && raw.status === 'error') {
    return { sessions: [], loadError: true }
  }
  return { sessions: [], loadError: false }
}

/** Users edit — sessions from server afterRead (no client fetch). */
export function UserSessionsField() {
  const { id, docPermissions } = useDocumentInfo()
  const userId = id != null ? String(id) : ''
  const canRead = Boolean(docPermissions?.read)
  const canRevoke = Boolean(docPermissions?.update)
  const rawSessions = useFormFields(([fields]) => fields.adminUserSessions?.value)
  const { sessions, loadError } = readSessions(rawSessions)

  if (!userId || !canRead) return null

  return (
    <div className='field-type'>
      <SessionsPanel
        canRevoke={canRevoke}
        loadError={loadError}
        sessions={sessions}
        targetUserId={userId}
      />
    </div>
  )
}
