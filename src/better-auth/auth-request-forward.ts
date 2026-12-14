import { ACCESS_SUITE_AUTH_API_BASE_PATH } from '../shared/paths/auth-api-path'

type AuthHandler = (request: Request) => Response | Promise<Response>

const internalForwards = new WeakSet<Request>()

export type SessionGenerationBinding = { userId: string; generation: string } | { denied: true }

const sessionGenerationBindings = new WeakMap<Request, SessionGenerationBinding>()

const trustDeviceExpiries = new WeakMap<Request, Date>()

/**
 * Remember when the trusted-device record this sign-in presented expires. Better Auth replaces that record after an
 * accepted sign-in with a fresh full-length one; the replacement must not outlive the original opt-in window.
 */
export function bindTrustDeviceExpiry(request: Request, expiresAt: Date): void {
  trustDeviceExpiries.set(request, expiresAt)
}

export function getTrustDeviceExpiry(request: Request | undefined): Date | undefined {
  return request ? trustDeviceExpiries.get(request) : undefined
}

/** True only for Request objects minted by this module for its own Better Auth dispatch. */
export function isInternalBetterAuthForward(request: Request): boolean {
  return internalForwards.has(request)
}

/** Bind a trusted generation snapshot to this request without placing it in browser-controlled data. */
export function bindSessionGeneration(request: Request, binding: SessionGenerationBinding): void {
  sessionGenerationBindings.set(request, binding)
}

export function getSessionGenerationBinding(
  request: Request | undefined
): SessionGenerationBinding | undefined {
  return request ? sessionGenerationBindings.get(request) : undefined
}

/** Re-dispatch to another path on the same Access Suite auth mount (Better Auth internal routes). */
export async function forwardAuthRequest(
  getHandler: () => AuthHandler,
  request: Request,
  targetPath: string,
  /** Serialized JSON when the incoming request body was already consumed. */
  serializedBody?: string,
  sessionGenerationBinding?: SessionGenerationBinding
): Promise<Response> {
  const url = new URL(request.url)
  const normalized = targetPath.startsWith('/') ? targetPath : `/${targetPath}`
  url.pathname = `${ACCESS_SUITE_AUTH_API_BASE_PATH}${normalized}`.replace(/\/{2,}/g, '/')

  const method = request.method
  const body = method === 'GET' || method === 'HEAD' ? undefined : serializedBody

  const headers = new Headers(request.headers)
  headers.delete('content-length')
  if (body !== undefined && body !== '') {
    headers.set('content-type', 'application/json')
  }

  const forwarded = new Request(url, {
    method,
    headers,
    body: body === '' ? undefined : body,
  })
  internalForwards.add(forwarded)
  if (sessionGenerationBinding) bindSessionGeneration(forwarded, sessionGenerationBinding)
  return getHandler()(forwarded)
}
