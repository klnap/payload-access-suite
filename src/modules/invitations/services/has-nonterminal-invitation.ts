import type { Payload } from 'payload'

/** Whether an outstanding (pending) invitation prevents the Auth password-setup lifecycle. */
export async function hasNonTerminalInvitation(payload: Payload, userId: string): Promise<boolean> {
  const found = await payload.find({
    collection: 'invitations',
    where: { and: [{ userId: { equals: userId } }, { status: { equals: 'pending' } }] },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  return found.docs.length > 0
}
