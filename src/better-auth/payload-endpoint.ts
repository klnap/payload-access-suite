import type { Endpoint, PayloadRequest } from 'payload'
import { readBoundedBody } from '../shared/http/parse-json-body'

/** Mount Better Auth under Payload's existing REST catch-all. */
export function createBetterAuthEndpoints(
  handler: (payload: PayloadRequest['payload'], request: Request) => Promise<Response>
): Endpoint[] {
  return (['get', 'post'] as const).map((method) => ({
    path: '/access-suite/auth/:path*',
    method,
    handler: async (req: PayloadRequest) => {
      if (!req.body) return handler(req.payload, req as Request)
      const bounded = await readBoundedBody(req)
      if ('response' in bounded) return bounded.response
      const headers = new Headers(req.headers)
      headers.delete('content-length')
      const request = req as Request
      return handler(
        req.payload,
        new Request(request.url, {
          method: request.method,
          headers,
          body: bounded.body,
          signal: request.signal,
        })
      )
    },
  }))
}
