import type { Payload } from 'payload'
import type { HostRuntimeDeps } from '../../plugin/runtime/types'
import { nativeRecordId } from '../collections/record-id'
import { resolveUsersSlugFromPayload } from '../collections/resolve-users-slug'

type HostRegistryGlobal = typeof globalThis & {
  __pasHosts?: WeakMap<Payload, HostRuntimeDeps>
}

const g = globalThis as HostRegistryGlobal
if (!g.__pasHosts) g.__pasHosts = new WeakMap()
const hosts = g.__pasHosts

/** Survive Turbopack/HMR module re-eval (Payload singleton stays; module lets do not). */
export function setRegisteredHost(payload: Payload, host: HostRuntimeDeps): void {
  hosts.set(payload, host)
}

/** Internal — serialized root bootstrap paths. */
export function getRegisteredHost(payload: Payload): HostRuntimeDeps {
  const host = hosts.get(payload)
  if (!host) {
    throw new Error(
      'payload-access-suite: host not initialized for this Payload instance — wait for onInit'
    )
  }
  return host
}

export function sendAuthenticatedPasswordEmail(
  payload: Payload,
  args: {
    kind: 'reset' | 'set'
    userId: string
    callerId: number | string
    channel: 'self_service' | 'admin'
  }
) {
  const send = getRegisteredHost(payload).nativePasswordEmail?.[args.kind]
  if (!send) throw new Error('Access Suite password email service unavailable')
  const userId = nativeRecordId(payload, resolveUsersSlugFromPayload(payload), args.userId)
  return send(
    { userId: String(userId) },
    {
      actor: { type: 'human', userId: args.callerId },
      channel: args.channel,
    }
  )
}
