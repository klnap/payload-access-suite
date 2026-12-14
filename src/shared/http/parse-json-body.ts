import type { PayloadRequest } from 'payload'

export const JSON_BODY_MAX_BYTES = 64 * 1024

type JsonBodyResult<T> = { body: T } | { response: Response }

function invalidJson(): JsonBodyResult<never> {
  return { response: Response.json({ error: 'Invalid JSON' }, { status: 400 }) }
}

function unsupportedMediaType(): JsonBodyResult<never> {
  return {
    response: Response.json({ error: 'Content-Type must be application/json' }, { status: 415 }),
  }
}

function oversizedBody(): JsonBodyResult<never> {
  return { response: Response.json({ error: 'Request body too large' }, { status: 413 }) }
}

export async function readBoundedBody(
  req: Pick<PayloadRequest, 'body' | 'headers'>
): Promise<JsonBodyResult<ArrayBuffer>> {
  const contentLength = req.headers.get('content-length')
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > JSON_BODY_MAX_BYTES) {
    try {
      await req.body?.cancel()
    } catch {}
    return oversizedBody()
  }

  if (!req.body) return invalidJson()

  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      totalBytes += value.byteLength
      if (totalBytes > JSON_BODY_MAX_BYTES) {
        try {
          await reader.cancel()
        } catch {}
        return oversizedBody()
      }
      chunks.push(value)
    }

    const bytes = new ArrayBuffer(totalBytes)
    const view = new Uint8Array(bytes)
    let offset = 0
    for (const chunk of chunks) {
      view.set(chunk, offset)
      offset += chunk.byteLength
    }
    return { body: bytes }
  } catch {
    return invalidJson()
  } finally {
    reader.releaseLock()
  }
}

export async function parseJsonBody<T>(
  req: Pick<PayloadRequest, 'body' | 'headers'>
): Promise<JsonBodyResult<T>> {
  const bounded = await readBoundedBody(req)
  if ('response' in bounded) return bounded
  // A cross-origin form or text/plain request needs no CORS preflight, so it is the only kind of request a
  // third-party page can send with ambient cookies. Requiring a JSON media type forces the preflight.
  if (!/^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(req.headers.get('content-type') ?? '')) {
    return unsupportedMediaType()
  }
  try {
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bounded.body)) as T
    return { body }
  } catch {
    return invalidJson()
  }
}
