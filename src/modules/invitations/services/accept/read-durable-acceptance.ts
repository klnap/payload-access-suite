import type { Payload } from 'payload'
import { quotedTableName } from '../../../../database/postgres/drizzle-access'
import { extractPool } from '../../../../database/postgres/pg-host'
import { normalizeEmail } from '../../../../shared/email/rendering/email'

/**
 * What the committed rows say about an acceptance whose outcome is unknown, read on a fresh connection outside the
 * failed transaction: `accepted` once activation and acceptance both committed, `cleanupSafe` only while the
 * anchor is still the untouched provisioning row of this operation.
 */
export async function readDurableInvitationAcceptance(args: {
  payload: Payload
  usersSlug: string
  invitationId: string
  userId: string
  email: string
  provisioningOperationId: string
}): Promise<{ accepted: boolean; cleanupSafe: boolean }> {
  const invitationTable = quotedTableName(args.payload, 'invitations')
  const usersTable = quotedTableName(args.payload, args.usersSlug)
  const client = await extractPool(args.payload).connect()

  try {
    const invitationResult = await client.query(
      `SELECT status, active_user_id FROM ${invitationTable} WHERE id = $1`,
      [args.invitationId]
    )
    const userResult = await client.query(
      `SELECT email, is_active, provisioning_status, provisioning_operation_id FROM ${usersTable} WHERE id = $1`,
      [args.userId]
    )
    const invitation = invitationResult.rows[0]
    const user = userResult.rows[0]
    const emailMatches =
      typeof user?.email === 'string' && normalizeEmail(user.email) === args.email

    return {
      accepted:
        invitation?.status === 'accepted' &&
        String(invitation.active_user_id) === args.userId &&
        user?.is_active === true &&
        user.provisioning_status === 'none' &&
        emailMatches,
      cleanupSafe:
        invitation?.status === 'pending' &&
        invitation.active_user_id == null &&
        user?.is_active === false &&
        user.provisioning_status === 'provisioning' &&
        user.provisioning_operation_id === args.provisioningOperationId &&
        emailMatches,
    }
  } finally {
    client.release()
  }
}
