import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

import { PAS_PREFIX } from '../../../core/identity/namespace'
import { deriveApiTokenStatus } from '../../../core/rbac/principals'

export { deriveApiTokenStatus }

/** Stable advisory-lock key material for database IDs with equivalent textual forms. */
export function canonicalApiTokenId(id: string | number): string {
  const value = String(id)
  if (/^[+-]?\d+$/.test(value)) return BigInt(value).toString()
  if (/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)) return value.toLowerCase()
  return value
}

const TOKEN_PREFIX = `${PAS_PREFIX}_`
const API_TOKEN_PATTERN = new RegExp(`^${TOKEN_PREFIX}([A-Za-z0-9_-]{43})$`)
const BEARER_TOKEN = new RegExp(`^Bearer\\s+(${TOKEN_PREFIX}[A-Za-z0-9_-]{43})$`, 'i')
const BEARER_ATTEMPT = new RegExp(`^Bearer\\s+${TOKEN_PREFIX}`, 'i')

export function createApiToken(secret: string): { token: string; digest: string } {
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`
  return { token, digest: digestApiToken(token, secret) }
}

export function digestApiToken(token: string, secret: string): string {
  return createHmac('sha256', secret).update(token).digest('hex')
}

export function parseApiTokenAuthorization(
  value: string | null | undefined
): { present: false } | { present: true; token: string | null } {
  if (typeof value !== 'string' || !BEARER_ATTEMPT.test(value)) return { present: false }
  const match = BEARER_TOKEN.exec(value)
  if (!match) return { present: true, token: null }
  const token = match[1]
  return token && API_TOKEN_PATTERN.test(token)
    ? { present: true, token }
    : { present: true, token: null }
}

export function apiTokenDigestsMatch(left: unknown, right: string): boolean {
  if (typeof left !== 'string' || !/^[a-f0-9]{64}$/i.test(left)) return false
  const leftBytes = Buffer.from(left, 'hex')
  const rightBytes = Buffer.from(right, 'hex')
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes)
}
