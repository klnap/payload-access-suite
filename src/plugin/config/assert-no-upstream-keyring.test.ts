import { describe, expect, test } from 'bun:test'
import { assertNoUpstreamKeyring } from './resolve-auth-config'

describe('assertNoUpstreamKeyring', () => {
  test('refuses a configured Better Auth keyring', () => {
    expect(() =>
      assertNoUpstreamKeyring({ BETTER_AUTH_SECRETS: '1:dummy-keyring-secret' })
    ).toThrow(/BETTER_AUTH_SECRETS/)
  })

  test('accepts an absent or empty keyring variable', () => {
    expect(() => assertNoUpstreamKeyring({})).not.toThrow()
    expect(() => assertNoUpstreamKeyring({ BETTER_AUTH_SECRETS: '' })).not.toThrow()
  })
})
