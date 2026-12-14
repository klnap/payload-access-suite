import type { Payload } from 'payload'
import type { BetterAuthInstance } from '../../better-auth/auth-users'
import type { AccessSuiteApi } from '../../plugin/runtime/access-suite-api'

type Runtime = {
  api: AccessSuiteApi
  auth: BetterAuthInstance
  handler: (request: Request) => Promise<Response>
}

type RegistryGlobal = typeof globalThis & {
  __pasSurfaces?: WeakMap<Payload, Runtime>
}

// Next.js server bundles and HMR can evaluate this module separately.
const registry = globalThis as RegistryGlobal
registry.__pasSurfaces ??= new WeakMap()
const runtimes = registry.__pasSurfaces

export function registerRuntime(payload: Payload, runtime: Runtime): void {
  runtimes.set(payload, runtime)
}

export function unregisterRuntime(payload: Payload): void {
  runtimes.delete(payload)
}

export function readAccessSuiteApi(payload: Payload): AccessSuiteApi | undefined {
  return runtimes.get(payload)?.api
}

function requireRuntime(payload: Payload): Runtime {
  const runtime = runtimes.get(payload)
  if (!runtime) {
    throw new Error(
      'Access Suite is not initialized for this Payload instance. Install accessSuite() and await Payload initialization with onInit enabled.'
    )
  }
  return runtime
}

/** Read the initialized trusted server API for this Payload instance. Authorize callers in application code. */
export function getAccessSuite(payload: Payload): AccessSuiteApi {
  return requireRuntime(payload).api
}

export function getRegisteredAuth(payload: Payload): BetterAuthInstance {
  return requireRuntime(payload).auth
}

export function getAccessSuiteHandler(payload: Payload): Runtime['handler'] {
  return requireRuntime(payload).handler
}
