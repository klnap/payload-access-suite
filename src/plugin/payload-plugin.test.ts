import { afterEach, describe, expect, it } from 'bun:test'
import type { Payload } from 'payload'
import {
  allowEmailLessMaintenance,
  assertLoginOtpCanBeDelivered,
} from '../shared/email/delivery/deliver-payload-email'

const original = { nodeEnv: process.env.NODE_ENV, phase: process.env.NEXT_PHASE }
afterEach(() => {
  if (original.nodeEnv === undefined) delete process.env.NODE_ENV
  else process.env.NODE_ENV = original.nodeEnv
  if (original.phase === undefined) delete process.env.NEXT_PHASE
  else process.env.NEXT_PHASE = original.phase
})
const withoutAdapter = () => ({ config: {}, email: { name: 'console' } }) as unknown as Payload

describe('assertLoginOtpCanBeDelivered', () => {
  it('refuses to serve OTP in every environment with the native console adapter', () => {
    delete process.env.NEXT_PHASE
    for (const environment of ['development', 'test', 'production']) {
      process.env.NODE_ENV = environment
      expect(() => assertLoginOtpCanBeDelivered(withoutAdapter(), true)).toThrow(
        'login OTP requires an email adapter'
      )
    }
  })

  it('allows host adapters, OTP opt-out, build and only the marked maintenance config', () => {
    const payload = withoutAdapter()
    const custom = { ...payload, config: { ...payload.config, email: () => ({}) } } as Payload
    delete process.env.NEXT_PHASE
    expect(() => assertLoginOtpCanBeDelivered(custom, true)).not.toThrow()
    expect(() => assertLoginOtpCanBeDelivered(payload, false)).not.toThrow()
    process.env.NEXT_PHASE = 'phase-production-build'
    expect(() => assertLoginOtpCanBeDelivered(payload, true)).not.toThrow()
    delete process.env.NEXT_PHASE
    allowEmailLessMaintenance(payload.config)
    expect(() => assertLoginOtpCanBeDelivered(payload, true)).not.toThrow()
    expect(() => assertLoginOtpCanBeDelivered(withoutAdapter(), true)).toThrow()
  })
})
