'use client'

import { HttpJsonError, postJson } from '../../../../shared/http/json-fetch'
import { API_PATH } from '../../../../shared/paths/api-paths'

/** Shared invite resend API. */
export async function resendInvite(args: {
  invitationId: string
  sendEmail: boolean
}): Promise<{ invitationId: string; inviteUrl?: string; emailSent?: boolean; expiresAt: string }> {
  try {
    const body = await postJson<{
      invitationId?: string
      inviteUrl?: string
      emailSent?: boolean
      expiresAt?: string
    }>(API_PATH.invitations.resend, args)
    if (!body.invitationId) {
      throw new Error('Invalid response')
    }
    // Email resends return `emailSent` and no link; the link comes back only for a link-only resend.
    return {
      invitationId: body.invitationId,
      ...(body.inviteUrl ? { inviteUrl: body.inviteUrl } : {}),
      ...(body.emailSent !== undefined ? { emailSent: body.emailSent } : {}),
      expiresAt: body.expiresAt ? String(body.expiresAt) : '',
    }
  } catch (err) {
    if (err instanceof HttpJsonError) throw err
    throw err instanceof Error ? err : new Error('Request failed')
  }
}
