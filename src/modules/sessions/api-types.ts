import type { SessionView } from './domain/session-view'

/** Trusted server operations over persisted sessions. */
export type SessionsApi = {
  /** List a user's sessions; headers identify the current session where required by policy. */
  list: (args: { targetUserId: string | number; headers: Headers }) => Promise<SessionView[]>
  /** Revoke the specified session by its opaque identifier. */
  revoke: (args: { targetUserId: string | number; sessionId: string }) => Promise<{ ok: true }>
  /** Revoke all persisted sessions for the target user. */
  revokeAll: (args: { targetUserId: string | number }) => Promise<{ ok: true }>
}
