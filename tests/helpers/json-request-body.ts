export function jsonRequestBody(body: unknown, headers?: HeadersInit) {
  const request = new Request('https://example.test', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...Object.fromEntries(new Headers(headers)) },
    body: JSON.stringify(body),
  })
  return { body: request.body, headers: request.headers }
}
