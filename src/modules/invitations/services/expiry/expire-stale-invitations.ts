import type { Payload } from 'payload'
import type { ExpireStaleInvitationsResult, InvitationsApi } from '../../api-types'

/** Marks pending invitations past `expiresAt` as expired through the runtime's `expire` operation. */
export async function expireStaleInvitations(args: {
  payload: Payload
  expire: InvitationsApi['expire']
  now?: Date
  limit?: number
}): Promise<ExpireStaleInvitationsResult> {
  const now = args.now ?? new Date()
  const limit = args.limit ?? 100
  const iso = now.toISOString()

  const found = await args.payload.find({
    collection: 'invitations',
    where: {
      and: [{ status: { equals: 'pending' } }, { expiresAt: { less_than: iso } }],
    },
    limit,
    depth: 0,
    overrideAccess: true,
  })

  const expired: ExpireStaleInvitationsResult['expired'] = []
  const errors: ExpireStaleInvitationsResult['errors'] = []

  for (const doc of found.docs) {
    const invitationId = doc.id
    try {
      const result = await args.expire({ invitationId })
      if (result.ok) expired.push(invitationId)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'expire failed'
      errors.push({ invitationId, message })
    }
  }

  return { scanned: found.docs.length, expired, errors }
}
