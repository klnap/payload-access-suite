import { describe, expect, test } from 'bun:test'
import type { CollectionConfig, Field } from 'payload'
import {
  authStoreSlug,
  createAuthStoreCollections,
  createAuthStoreCollectionsFromOptions,
  isAuthStoreCollection,
  RATE_LIMIT_SLUG,
} from './auth-store-collections'

const withOtp = createAuthStoreCollectionsFromOptions({ loginOtp: true })
const withoutOtp = createAuthStoreCollectionsFromOptions({ loginOtp: false })

const bySlug = (list: CollectionConfig[], slug: string) => {
  const found = list.find((c) => c.slug === slug)
  if (!found) throw new Error(`missing collection ${slug}`)
  return found
}

const field = (collection: CollectionConfig, name: string) => {
  const found = collection.fields.find((f) => 'name' in f && f.name === name)
  if (!found) throw new Error(`missing field ${name} on ${collection.slug}`)
  return found as Field & { name: string }
}

describe('authStoreSlug', () => {
  test('prefixes and pluralizes Better Auth model names', () => {
    expect(authStoreSlug('session')).toBe('pas-sessions')
    expect(authStoreSlug('verification')).toBe('pas-verifications')
    expect(authStoreSlug('twoFactor')).toBe('pas-two-factors')
  })
})

describe('Auth Store collections', () => {
  test('one collection per Better Auth model, users and the built-in rate limiter excluded', () => {
    const slugs = withOtp.map((c) => c.slug).sort()
    expect(slugs).toEqual([
      'pas-accounts',
      RATE_LIMIT_SLUG,
      'pas-sessions',
      'pas-two-factors',
      'pas-verifications',
    ])
  })

  test('two-factor collection exists only when login OTP is on', () => {
    expect(withoutOtp.map((c) => c.slug)).not.toContain('pas-two-factors')
  })

  test('every collection is closed to REST, GraphQL, Admin and every access operation', async () => {
    for (const collection of withOtp) {
      expect(isAuthStoreCollection(collection)).toBe(true)
      expect(collection.graphQL).toBe(false)
      expect(collection.endpoints).toBe(false)
      expect(collection.admin?.hidden).toBe(true)
      expect(collection.versions).toBe(false)
      expect(collection.trash).toBe(false)
      expect(collection.timestamps).toBe(false)
      for (const op of ['create', 'read', 'update', 'delete', 'unlock', 'readVersions'] as const) {
        const access = collection.access?.[op]
        expect(typeof access).toBe('function')
        expect(
          await access?.({ req: { user: { id: 'super-admin', roles: ['Editor'] } } } as never)
        ).toBe(false)
      }
    }
  })

  test('host collections are not marked as Auth Store', () => {
    expect(isAuthStoreCollection({ custom: {} })).toBe(false)
    expect(isAuthStoreCollection({})).toBe(false)
  })
})

describe('Auth Store fields', () => {
  test('unique token and optional device fields on sessions', () => {
    const sessions = bySlug(withOtp, 'pas-sessions')
    expect(field(sessions, 'token')).toMatchObject({ type: 'text', required: true, unique: true })
    expect(field(sessions, 'ipAddress')).toMatchObject({ type: 'text', required: false })
    expect(field(sessions, 'expiresAt')).toMatchObject({ type: 'date', required: true })
  })

  test('userId is an indexed text column, not a relationship (cleanup is explicit)', () => {
    for (const slug of ['pas-sessions', 'pas-accounts', 'pas-two-factors']) {
      const userId = field(bySlug(withOtp, slug), 'userId')
      expect(userId).toMatchObject({ type: 'text', required: true, index: true })
    }
  })

  test('Access Suite additional fields are unique and optional', () => {
    expect(field(bySlug(withOtp, 'pas-accounts'), 'pasProvisioningId')).toMatchObject({
      type: 'text',
      required: false,
      unique: true,
    })
    expect(field(bySlug(withOtp, 'pas-verifications'), 'invitationId')).toMatchObject({
      type: 'text',
      required: false,
      unique: true,
    })
  })

  test('credential and token columns stay optional where Better Auth leaves them optional', () => {
    const accounts = bySlug(withOtp, 'pas-accounts')
    for (const name of ['password', 'accessToken', 'refreshToken', 'idToken', 'scope']) {
      expect(field(accounts, name)).toMatchObject({ type: 'text', required: false })
    }
  })

  test('booleans become checkboxes and keep the Better Auth default', () => {
    expect(field(bySlug(withOtp, 'pas-two-factors'), 'verified')).toMatchObject({
      type: 'checkbox',
      defaultValue: true,
    })
    const synthetic = createAuthStoreCollections({
      thing: { modelName: 'thing', fields: { flag: { type: 'boolean', required: false } } },
    } as never)
    expect(field(bySlug(synthetic, 'pas-things'), 'flag')).toMatchObject({
      type: 'checkbox',
      defaultValue: false,
    })
  })

  test('rate limit buckets are keyed uniquely', () => {
    const limits = bySlug(withOtp, RATE_LIMIT_SLUG)
    expect(field(limits, 'key')).toMatchObject({ type: 'text', required: true, unique: true })
    expect(field(limits, 'count')).toMatchObject({ type: 'number', required: true })
    expect(field(limits, 'lastRequest')).toMatchObject({ type: 'number', required: true })
  })

  test('an unmapped Better Auth field type fails loudly', () => {
    expect(() =>
      createAuthStoreCollections({
        thing: { modelName: 'thing', fields: { odd: { type: ['a', 'b'] as never } } },
      } as never)
    ).toThrow(/no Auth Store mapping/)
  })
})
