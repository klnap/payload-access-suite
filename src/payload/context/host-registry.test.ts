import { describe, expect, it } from 'bun:test'
import { getRegisteredHost, setRegisteredHost } from './host-registry'

describe('Payload host registry', () => {
  it('keeps host dependencies scoped to each Payload instance', () => {
    const payloadA = {} as never
    const payloadB = {} as never
    const hostA = { getPayload: async () => payloadA } as never
    const hostB = { getPayload: async () => payloadB } as never

    setRegisteredHost(payloadA, hostA)
    setRegisteredHost(payloadB, hostB)

    expect(getRegisteredHost(payloadA)).toBe(hostA)
    expect(getRegisteredHost(payloadB)).toBe(hostB)
  })

  it('fails clearly when a Payload instance has not initialized Access Suite', () => {
    expect(() => getRegisteredHost({} as never)).toThrow(
      'payload-access-suite: host not initialized for this Payload instance'
    )
  })
})
