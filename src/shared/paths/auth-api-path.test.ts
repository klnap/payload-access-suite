import { describe, expect, test } from 'bun:test'
import { ACCESS_SUITE_AUTH_API_BASE_PATH, accessSuiteAuthApiUrl } from './auth-api-path'

describe('auth-api-path', () => {
  test('ACCESS_SUITE_AUTH_API_BASE_PATH is under /api/access-suite', () => {
    expect(ACCESS_SUITE_AUTH_API_BASE_PATH).toBe('/api/access-suite/auth')
  })

  test('accessSuiteAuthApiUrl joins relative paths', () => {
    expect(accessSuiteAuthApiUrl('/sign-out')).toBe('/api/access-suite/auth/sign-out')
    expect(accessSuiteAuthApiUrl('sign-in/email')).toBe('/api/access-suite/auth/sign-in/email')
  })
})
