import { expect, test } from 'bun:test'
import { JSON_BODY_MAX_BYTES, parseJsonBody } from './parse-json-body'

test('parses bounded JSON request bodies', async () => {
  const request = new Request('https://example.test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: 'dummy' }),
  })

  expect(await parseJsonBody(request)).toEqual({ body: { token: 'dummy' } })
})

test('rejects oversized content-length before reading the request body', async () => {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(1))
    },
    cancel() {},
  })
  const request = {
    body,
    headers: new Headers({ 'content-length': String(JSON_BODY_MAX_BYTES + 1) }),
  }

  const result = await parseJsonBody(request)
  expect('response' in result && result.response.status).toBe(413)
})

test('rejects oversized bodies when content-length understates the byte count', async () => {
  const request = new Request('https://example.test', {
    method: 'POST',
    headers: { 'content-length': '1' },
    body: JSON.stringify({ padding: 'x'.repeat(JSON_BODY_MAX_BYTES) }),
  })

  const result = await parseJsonBody(request)
  expect('response' in result && result.response.status).toBe(413)
})

test('rejects streamed bodies that exceed the byte limit without a content-length header', async () => {
  let cancelled = false
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(JSON_BODY_MAX_BYTES + 1))
    },
    cancel() {
      cancelled = true
    },
  })
  const request = { body, headers: new Headers() }

  const result = await parseJsonBody(request)
  expect('response' in result && result.response.status).toBe(413)
  expect(cancelled).toBe(true)
})

test('rejects a JSON body that is not declared as JSON, so no simple cross-origin request can carry one', async () => {
  for (const contentType of [
    'text/plain',
    'application/x-www-form-urlencoded',
    'multipart/form-data',
  ]) {
    const request = new Request('https://example.test', {
      method: 'POST',
      headers: { 'content-type': contentType },
      body: JSON.stringify({ sessionId: 'dummy' }),
    })
    const result = await parseJsonBody(request)
    expect('response' in result && result.response.status).toBe(415)
  }
  const missing = await parseJsonBody({
    body: new Request('https://example.test', { method: 'POST', body: '{}' }).body,
    headers: new Headers(),
  })
  expect('response' in missing && missing.response.status).toBe(415)
})

test('accepts JSON media types with parameters and structured suffixes', async () => {
  for (const contentType of ['application/json; charset=utf-8', 'application/vnd.api+json']) {
    const request = new Request('https://example.test', {
      method: 'POST',
      headers: { 'content-type': contentType },
      body: JSON.stringify({ ok: true }),
    })
    expect(await parseJsonBody(request)).toEqual({ body: { ok: true } })
  }
})
