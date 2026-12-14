type IssueBody = {
  name: unknown
  expiresAt: unknown
  description: unknown
  permissions: unknown
}

/** POST to the secure issue endpoint. `error` is the server's message, when it gave one; network errors throw. */
export async function requestApiTokenIssue(
  apiRoute: string,
  body: IssueBody
): Promise<{ ok: true; token: string; id: string | number } | { ok: false; error?: string }> {
  const response = await fetch(`${apiRoute.replace(/\/$/, '')}/api-tokens/issue`, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const result = (await response.json()) as {
    error?: string
    token?: string
    doc?: { id?: string | number }
  }
  if (!response.ok || typeof result.token !== 'string' || result.doc?.id == null) {
    return { ok: false, error: result.error }
  }
  return { ok: true, token: result.token, id: result.doc.id }
}
