import { describe, expect, it } from 'bun:test'
import type { Payload } from 'payload'
import { assertRuntimeSelfCheck } from './runtime-self-check'

function makeArgs(transactionID: string | null = 'tx-1') {
  const payload = {
    db: {
      allowIDOnCreate: true,
      drizzle: {},
      tables: {},
      beginTransaction: async () => transactionID,
      rollbackTransaction: async () => {},
    },
    collections: {
      users: {
        config: {
          versions: false,
          fields: [
            'email',
            'firstName',
            'lastName',
            'roles',
            'provisioningStatus',
            'provisioningOperationId',
            'isActive',
          ].map((name) => ({ name })),
        },
      },
      roles: { config: { versions: false } },
      invitations: { config: { versions: false } },
    },
  } as unknown as Payload

  return { payload }
}

describe('assertRuntimeSelfCheck', () => {
  it('accepts Payload-managed IDs and closes the startup transaction', async () => {
    const args = makeArgs()
    let rollbackCalls = 0
    args.payload.db.rollbackTransaction = async () => {
      rollbackCalls += 1
    }

    await expect(assertRuntimeSelfCheck(args)).resolves.toBeUndefined()
    expect(rollbackCalls).toBe(1)
  })

  it('does not require invitations when that module is off', async () => {
    const args = makeArgs()
    delete (args.payload.collections as Record<string, unknown>).invitations
    await expect(assertRuntimeSelfCheck(args)).resolves.toBeUndefined()
  })

  it('rejects an adapter without Drizzle internals', async () => {
    const args = makeArgs()
    delete (args.payload.db as Record<string, unknown>).drizzle
    await expect(assertRuntimeSelfCheck(args)).rejects.toThrow('@payloadcms/db-postgres')
  })

  it('rejects adapters that cannot begin a transaction', async () => {
    const args = makeArgs(null)
    await expect(assertRuntimeSelfCheck(args)).rejects.toThrow(
      'payload-access-suite: Better Auth requires Payload transaction support'
    )
  })
})
