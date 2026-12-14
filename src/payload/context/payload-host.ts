import type { HostRuntimeDeps } from '../../plugin/runtime/types'

/** Untyped Payload surface — avoids host GeneratedTypes leaking into package. */
export type HostPayload = any

export async function hostPayload(host: HostRuntimeDeps): Promise<HostPayload> {
  return host.getPayload()
}
