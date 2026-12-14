import type { PayloadRequest } from 'payload'
import { readAccessSuiteApi } from '../../../payload/context/access-suite-surface'
import type { SessionView } from '../../sessions/index'
import type { UserAuthAccountInsights } from '../domain/user-auth-account-insights'

export type { UserAuthAccountInsights } from '../domain/user-auth-account-insights'

function isSingleUserDocumentRead(req: PayloadRequest, usersSlug: string): boolean {
  if (req.query?.limit != null) return false
  const raw = req.url
  if (raw) {
    try {
      const path = new URL(raw, 'http://payload.local').pathname
      if (path.startsWith('/api/')) {
        const segments = path.split('/').filter(Boolean)
        if (segments.length === 3 && segments[1] === usersSlug) {
          const id = segments[2]
          return id != null && id.length > 0 && id !== 'access'
        }
      }
    } catch {
      // fall through
    }
  }
  const routeId = (req as { routeParams?: { id?: string } }).routeParams?.id
  return typeof routeId === 'string' && routeId.length > 0
}

export function shouldEnrichUserAdminDocument(req: PayloadRequest, usersSlug: string): boolean {
  return isSingleUserDocumentRead(req, usersSlug)
}

export async function loadUserAuthAccountInsights(args: {
  payload: PayloadRequest['payload']
  userId: string
}): Promise<UserAuthAccountInsights> {
  const api = readAccessSuiteApi(args.payload)
  let hasPassword = false

  if (api) {
    hasPassword = await api.users.hasPasswordLogin({ userId: args.userId })
  }

  let lastLoginAt: string | null = null
  if (api) {
    try {
      const sessions = await api.sessions.list({
        targetUserId: args.userId,
        headers: new Headers(),
      })
      for (const row of sessions) {
        const candidate = row.updatedAt || row.createdAt
        if (!candidate) continue
        if (!lastLoginAt || candidate > lastLoginAt) lastLoginAt = candidate
      }
    } catch {
      lastLoginAt = null
    }
  }

  return {
    hasPassword,
    lastLoginAt,
  }
}

export async function loadAdminUserSessions(args: {
  payload: PayloadRequest['payload']
  userId: string
  headers: Headers
}): Promise<SessionView[]> {
  const api = readAccessSuiteApi(args.payload)
  if (!api) return []
  return api.sessions.list({
    targetUserId: args.userId,
    headers: args.headers,
  })
}
