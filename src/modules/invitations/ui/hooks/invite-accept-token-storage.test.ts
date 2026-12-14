import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import {
  clearInviteAccepted,
  markInviteAccepted,
  readInviteAccepted,
  readInviteTokenFromQuery,
} from './invite-accept-token-storage'

const VALID_TOKEN = 'A'.repeat(43)

function mockSessionStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
    removeItem: (key: string) => {
      map.delete(key)
    },
  } as Storage
}

describe('invite accept sessionStorage', () => {
  beforeEach(() => {
    ;(globalThis as { sessionStorage?: Storage }).sessionStorage = mockSessionStorage()
  })

  afterEach(() => {
    delete (globalThis as { sessionStorage?: Storage }).sessionStorage
  })

  test('reads the single token query parameter', () => {
    expect(readInviteTokenFromQuery(`?token=${VALID_TOKEN}`)).toBe(VALID_TOKEN)
    expect(readInviteTokenFromQuery(`token=${VALID_TOKEN}`)).toBe(VALID_TOKEN)
  })

  test('rejects missing, empty, malformed, duplicate and legacy fragment tokens', () => {
    expect(readInviteTokenFromQuery('')).toBeNull()
    expect(readInviteTokenFromQuery('?id=inv-1')).toBeNull()
    expect(readInviteTokenFromQuery('?token=')).toBeNull()
    expect(readInviteTokenFromQuery('?token=short-token')).toBeNull()
    expect(readInviteTokenFromQuery(`?token=${'A'.repeat(42)}!`)).toBeNull()
    expect(readInviteTokenFromQuery(`?token=${VALID_TOKEN}&token=${VALID_TOKEN}`)).toBeNull()
    expect(readInviteTokenFromQuery(`?token=${VALID_TOKEN}&token=`)).toBeNull()
  })

  test('accepted marker survives refresh without storing the invitation token', () => {
    markInviteAccepted()
    expect(readInviteAccepted()).toBe(true)
    expect(sessionStorage.getItem('access-invite-session')).toBeNull()
    clearInviteAccepted()
    expect(readInviteAccepted()).toBe(false)
  })
})
