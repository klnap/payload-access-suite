import type { SessionsApi } from '../api-types'

/** Sensitive operations require a session created by a sign-in within this window. */
const FRESH_SESSION_MAX_AGE_MS = 10 * 60 * 1000

const REAUTH_REQUIRED_ERROR = 'Reauthentication required' as const

/**
 * True when the session making this request (cookie or bearer in `headers`) belongs to
 * `userId` and was created by a sign-in (password or OTP) within `maxAgeMs`.
 * Better Auth refreshes keep `createdAt`, so only a new sign-in renews freshness.
 * Fails closed: no current session, unparseable timestamp or lookup error → false.
 */
export async function isCurrentSessionFresh(args: {
  api: { sessions: Pick<SessionsApi, 'list'> }
  userId: string
  headers: Headers
  maxAgeMs?: number
}): Promise<boolean> {
  try {
    const sessions = await args.api.sessions.list({
      targetUserId: args.userId,
      headers: args.headers,
    })
    const current = sessions.find((s) => s.isCurrent)
    const createdAt = current ? Date.parse(current.createdAt) : Number.NaN
    if (!Number.isFinite(createdAt)) return false
    return Date.now() - createdAt <= (args.maxAgeMs ?? FRESH_SESSION_MAX_AGE_MS)
  } catch {
    return false
  }
}

export function reauthRequiredResponse(): Response {
  return Response.json({ error: REAUTH_REQUIRED_ERROR, code: 'REAUTH_REQUIRED' }, { status: 403 })
}
