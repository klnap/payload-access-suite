import { describe, expect, test } from 'bun:test'
import { readAccessTabPreference } from './read-access-tab-preference'

function fakePayload(docs: unknown[]) {
  const calls: Array<Record<string, unknown>> = []
  return {
    calls,
    payload: {
      find: async (args: Record<string, unknown>) => {
        calls.push(args)
        return { docs }
      },
    },
  }
}

describe('readAccessTabPreference authorization', () => {
  test('reads with access enforcement and the signed-in user as the requester', async () => {
    const { payload, calls } = fakePayload([])
    const user = { id: 'u1', collection: 'users' }
    await readAccessTabPreference(payload as never, user)
    expect(calls[0]).toMatchObject({
      collection: 'payload-preferences',
      overrideAccess: false,
      user,
    })
  })

  test('returns the stored tab when it is valid', async () => {
    const { payload } = fakePayload([{ value: 'roles' }])
    expect(await readAccessTabPreference(payload as never, { id: 'u1', collection: 'users' })).toBe(
      'roles'
    )
  })

  test('falls back to the default tab for an unknown value', async () => {
    const { payload } = fakePayload([{ value: 'not-a-tab' }])
    expect(await readAccessTabPreference(payload as never, { id: 'u1', collection: 'users' })).toBe(
      'users'
    )
  })
})
