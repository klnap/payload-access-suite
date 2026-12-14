import { describe, expect, it } from 'bun:test'
import type { Payload } from 'payload'
import { stripOwnedId } from './create-data'

describe('stripOwnedId', () => {
  it('lets a collection-owned ID field generate its primary key', () => {
    const payload = {
      db: { allowIDOnCreate: true, defaultIDType: 'text' },
      collections: {
        accounts: { config: { fields: [{ name: 'id', type: 'text' }] } },
      },
    } as unknown as Payload

    expect(stripOwnedId(payload, 'accounts', { id: 'better-auth-id', userId: 'user-1' })).toEqual({
      userId: 'user-1',
    })
  })

  it('keeps IDs for collections without a custom ID field', () => {
    const payload = {
      db: { allowIDOnCreate: true, defaultIDType: 'text' },
      collections: {
        accounts: { config: { fields: [{ name: 'userId', type: 'text' }] } },
      },
    } as unknown as Payload

    expect(stripOwnedId(payload, 'accounts', { id: 'better-auth-id', userId: 'user-1' })).toEqual({
      id: 'better-auth-id',
      userId: 'user-1',
    })
  })

  it('lets the adapter generate IDs on default serial and UUID hosts', () => {
    for (const db of [
      { allowIDOnCreate: true, defaultIDType: 'number' },
      { allowIDOnCreate: false, defaultIDType: 'text' },
    ]) {
      const payload = { db, collections: {} } as unknown as Payload
      expect(stripOwnedId(payload, 'accounts', { id: 'auth-id' })).toEqual({})
    }
  })
})
