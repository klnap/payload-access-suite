type IssueBody = {
  name: unknown
  expiresAt: unknown
  description: unknown
  permissions: unknown
}

/** POST to the secure issue endpoint. */
export async function requestApiTokenIssue(
  apiRoute: string,
  body: IssueBody | { rotateTokenId: string | number }
): Promise<{ token: string; id: string | number }> {
  const response = await fetch(`${apiRoute.replace(/\/$/, '')}/api-tokens/issue`, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const result = (await response.json()) as {
    token?: string
    doc?: { id?: string | number }
  }
  if (!response.ok || typeof result.token !== 'string' || result.doc?.id == null) {
    throw new Error('Token issuance failed')
  }
  return { token: result.token, id: result.doc.id }
}
