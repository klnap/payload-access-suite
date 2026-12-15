import { describe, expect, test } from 'bun:test'
import {
  apiTokenDigestsMatch,
  canonicalApiTokenId,
  createApiToken,
  deriveApiTokenStatus,
  digestApiToken,
  parseApiTokenAuthorization,
} from './api-token'

describe('API token credentials', () => {
  test('canonicalizes equivalent Postgres serial and UUID IDs for advisory locks', () => {
    expect(canonicalApiTokenId('00042')).toBe(canonicalApiTokenId(42))
    expect(canonicalApiTokenId('+00042')).toBe(canonicalApiTokenId('42'))
    expect(canonicalApiTokenId('A0B1C2D3-E4F5-6789-ABCD-EF0123456789')).toBe(
      'a0b1c2d3-e4f5-6789-abcd-ef0123456789'
    )
    expect(canonicalApiTokenId('human-readable-id')).toBe('human-readable-id')
  })

  test('generates a 32-byte Base64URL secret and stores only its keyed digest', () => {
    const { token, digest } = createApiToken('server secret')
    expect(token).toMatch(/^pas_[A-Za-z0-9_-]{43}$/)
    expect(digest).toMatch(/^[a-f0-9]{64}$/)
    expect(digest).toBe(digestApiToken(token, 'server secret'))
    expect(apiTokenDigestsMatch(digest, digestApiToken(token, 'server secret'))).toBe(true)
    expect(apiTokenDigestsMatch(digest, digestApiToken(token, 'different secret'))).toBe(false)
  })

  test('accepts only the Bearer token scheme and exact secret format', () => {
    expect(parseApiTokenAuthorization('Bearer pas_'.concat('a'.repeat(43)))).toEqual({
      present: true,
      token: `pas_${'a'.repeat(43)}`,
    })
    expect(parseApiTokenAuthorization('Bearer pas_short')).toEqual({ present: true, token: null })
    expect(parseApiTokenAuthorization('pas_token')).toEqual({ present: false })
    expect(parseApiTokenAuthorization('Basic pas_token')).toEqual({ present: false })
  })

  test('derives permanent revocation before expiration and then active status', () => {
    const now = new Date('2026-11-26T12:00:00.000Z')
    expect(deriveApiTokenStatus({ revokedAt: now, expiresAt: now, now })).toBe('revoked')
    expect(deriveApiTokenStatus({ expiresAt: now, now })).toBe('expired')
    expect(deriveApiTokenStatus({ expiresAt: new Date(now.getTime() + 1), now })).toBe('active')
  })
})
