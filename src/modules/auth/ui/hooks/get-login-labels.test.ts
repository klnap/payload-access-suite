import { describe, expect, test } from 'bun:test'
import { getLoginViewLabels } from './get-login-labels'

describe('getLoginViewLabels', () => {
  const t = (key: string, options?: Record<string, string | number>) =>
    options ? `${key}:${JSON.stringify(options)}` : key

  test('contains only serializable values (passed to a client component)', () => {
    const labels = getLoginViewLabels(t)
    for (const value of Object.values(labels)) {
      expect(typeof value).toBe('string')
    }
  })

  test('digit label keeps placeholders for the client to fill', () => {
    const labels = getLoginViewLabels(t)
    expect(labels.otpDigitLabel).toContain('__CURRENT__')
    expect(labels.otpDigitLabel).toContain('__TOTAL__')
  })

  test('guest labels use the Access Suite translation namespace consistently', () => {
    const keys: string[] = []
    getLoginViewLabels((key, options) => {
      keys.push(key)
      return options ? `${key}:${JSON.stringify(options)}` : key
    })

    expect(keys).toContain('accessSuite:views:common:email')
    expect(keys).toContain('accessSuite:views:common:password')
    expect(keys).toContain('accessSuite:views:common:unauthorized')
    expect(keys).not.toContain('general:email')
    expect(keys).not.toContain('general:password')
    expect(keys).not.toContain('error:emailOrPasswordIncorrect')
  })
})
