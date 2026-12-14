import type { Payload } from 'payload'
import { registerRuntime } from '../../src/payload/context/access-suite-surface'

/** Unit fixtures provide only the operations exercised by the endpoint under test. */
export function registerTestAccessSuite<T extends object>(payload: T, api: object): T {
  registerRuntime(payload as unknown as Payload, { api } as Parameters<typeof registerRuntime>[1])
  return payload
}
