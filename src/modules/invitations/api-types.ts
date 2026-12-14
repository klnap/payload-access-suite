import type { InvitationAcceptanceResult } from './config/types'

export type ExpireStaleInvitationsResult = {
  scanned: number
  expired: Array<string | number>
  errors: Array<{ invitationId: string | number; message: string }>
}

/** Trusted server operations over invitation lifecycle records. */
export type InvitationsApi = {
  /** Issue an invitation or rotate its token. Keep the returned invitation URL server-side. */
  issue: (args: {
    userId?: string | number
    email: string
    /** At least one role is required and must be authorized for delegation. */
    roleIds: Array<string | number>
    reason: 'create' | 'resend'
    /** Required for `create`; a resend keeps the names already on the invitation. */
    firstName?: string
    lastName?: string
    /** Application-owned fields of the host users collection, validated now and applied when accepted. */
    data?: Record<string, unknown>
    sendEmail?: boolean
    invitationId?: string | number
  }) => Promise<{
    invitationId: string | number
    expiresAt: Date
    inviteUrl: string
    emailSent: boolean
  }>
  /** Mark a pending invitation expired. */
  expire: (args: { invitationId: string | number }) => Promise<{ ok: boolean }>
  /**
   * Expire pending invitations past `expiresAt`, one `expire` call each. Failures are reported per
   * record. The plugin registers no job: schedule this from cron, a Payload job, or a worker.
   * `limit` defaults to 100; `now` defaults to the current time.
   */
  expireStale: (options?: { now?: Date; limit?: number }) => Promise<ExpireStaleInvitationsResult>
  /** Revoke a pending invitation. */
  revoke: (args: { invitationId: string | number }) => Promise<{ ok: boolean }>
  /** Accept an invitation using its single-use token. */
  accept: (args: {
    invitationId: string | number
    token: string
    password?: string
    request?: Request
  }) => Promise<InvitationAcceptanceResult>
}
