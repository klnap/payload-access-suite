import { describe, expect, test } from 'bun:test'
import { classifyPasswordResetFailure } from './password-reset-errors'

describe('classifyPasswordResetFailure', () => {
  test('keeps invalid and expired tokens distinct from other failures', () => {
    expect(classifyPasswordResetFailure('INVALID_TOKEN')).toBe('invalid-token')
  })

  test('surfaces invalid password requests as policy errors', () => {
    for (const code of [
      'INVALID_BODY',
      'INVALID_PASSWORD',
      'VALIDATION_ERROR',
      'PASSWORD_TOO_SHORT',
    ]) {
      expect(classifyPasswordResetFailure(code)).toBe('password-policy')
    }
    expect(classifyPasswordResetFailure('PASSWORD_TOO_LONG')).toBe('password-too-long')
  })

  test('surfaces throttling and leaves unexpected errors generic', () => {
    expect(classifyPasswordResetFailure('TOO_MANY_REQUESTS')).toBe('rate-limit')
    expect(classifyPasswordResetFailure('RATE_LIMITED')).toBe('rate-limit')
    expect(classifyPasswordResetFailure('INTERNAL_SERVER_ERROR')).toBe('unexpected')
    expect(classifyPasswordResetFailure(undefined)).toBe('unexpected')
  })
})
