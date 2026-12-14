import { createLocalReq, type Payload } from 'payload'
import { newId } from '../../../core/identity/ids'
import { runWithInternalOperation } from '../../../payload/context/operation-als'
import type { HostRuntimeDeps } from '../../../plugin/runtime/types'
import { applicationFieldNames } from '../collections/patch/compose-fields'
import { ensureProvisioningAnchor } from './ensure-provisioning-anchor'

/**
 * Runs the host's own validation, defaults and hooks for a prospective user, then rolls everything back.
 * An invitation is only worth issuing if the user it will create can actually be created; otherwise it
 * would fail at acceptance. Skipped when the host has no application fields (names are validated separately).
 * Hooks run inside the rolled-back transaction, with `context.pasDryRun` set so a host can skip external effects.
 */
export async function assertUserCreatable(
  host: HostRuntimeDeps,
  payload: Payload,
  usersSlug: string,
  args: {
    email: string
    firstName: string
    lastName: string
    roleIds: string[]
    data: Record<string, unknown>
  }
): Promise<void> {
  const config = payload.collections[usersSlug]?.config
  if (!config || applicationFieldNames(config.fields, usersSlug).length === 0) return
  const transactionID = await payload.db.beginTransaction()
  if (transactionID == null) throw new Error('transactions are required to validate user data')
  try {
    const req = await createLocalReq({ req: { transactionID } }, payload)
    // Bootstrap has no role yet (the SuperAdmin role is created only after the user would be valid): a throwaway
    // role lives and dies inside the same rolled-back transaction.
    const roleIds =
      args.roleIds.length > 0
        ? args.roleIds
        : [
            String(
              (
                await payload.create({
                  collection: 'roles',
                  data: {
                    name: `validate-${newId()}`,
                    permissions: { collections: {}, globals: {}, register: {} },
                  },
                  overrideAccess: true,
                  req,
                })
              ).id
            ),
          ]
    await runWithInternalOperation(
      {
        kind: 'INVITATION_ACCEPT_PROVISION',
        model: 'invitations',
        targetId: 'validate',
        fields: ['userId'],
        provisioningOperationId: newId(),
      },
      () =>
        ensureProvisioningAnchor(host, {
          ...args,
          roleIds,
          provisioningOperationId: newId(),
          req,
          dryRun: true,
        })
    )
  } catch (error) {
    // The original failure is the one to report; a failed rollback must not hide it (or pass silently).
    await payload.db.rollbackTransaction(transactionID).catch(() => {})
    throw error
  }
  await payload.db.rollbackTransaction(transactionID)
}
