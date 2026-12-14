import { hostPayload } from '../../../payload/context/payload-host'
import type { HostRuntimeDeps } from '../../../plugin/runtime/types'
import type { InvitationStatus } from '../domain/state-machine'
import { transitionInvitation } from './invitation-transition'

/** Supersede every pending invitation of a user being deleted, so invite-accept cannot recreate it. */
export async function supersedePendingInvitationsForUser(
  host: HostRuntimeDeps,
  userId: string
): Promise<void> {
  const payload = await hostPayload(host)
  const invites = await payload.find({
    collection: 'invitations',
    where: {
      and: [{ userId: { equals: userId } }, { status: { equals: 'pending' } }],
    },
    limit: 50,
    depth: 0,
    overrideAccess: true,
  })
  for (const inv of invites.docs) {
    await transitionInvitation(host, {
      id: String(inv.id),
      from: inv.status as InvitationStatus,
      to: 'superseded',
      terminalReason: 'user-deleted',
    })
  }
}
