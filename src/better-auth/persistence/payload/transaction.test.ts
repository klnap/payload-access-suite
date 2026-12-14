import { describe, expect, it } from 'bun:test'
import type { Payload } from 'payload'
import { createPayloadAuthAdapter } from './index'

describe('Payload Better Auth adapter transactions', () => {
  it('rejects a transaction scope when Payload cannot begin a transaction', async () => {
    const payload = {
      db: {
        beginTransaction: async () => null,
      },
    } as unknown as Payload
    const database = createPayloadAuthAdapter({
      payload,
      usersSlug: 'users',
    }) as unknown as (options: never) => {
      transaction: (callback: (adapter: unknown) => Promise<unknown>) => Promise<unknown>
    }
    const adapter = database({} as never)
    let callbackExecuted = false
    const callback = async () => {
      callbackExecuted = true
    }

    await expect(adapter.transaction(callback)).rejects.toThrow(
      'payload-access-suite: Better Auth transactions require Payload transaction support'
    )
    expect(callbackExecuted).toBe(false)
  })
})
