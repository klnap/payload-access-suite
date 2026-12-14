import { describe, expect, test } from 'bun:test'
import { resolveLoginCustomFromConfig } from './login-custom'

describe('resolveLoginCustomFromConfig', () => {
  test('uses Payload forgot route when configured', () => {
    const resolved = resolveLoginCustomFromConfig({
      custom: {},
      admin: { routes: { forgot: '/forgot' } },
    } as never)
    expect(resolved.forgotRoute).toBe('/forgot')
  })

  test('uses standard six digit Login OTP configuration', () => {
    const resolved = resolveLoginCustomFromConfig({ custom: {}, admin: {} } as never)
    expect(resolved.loginOtp).toBe(false)
  })
})
