import { postJson } from './json-fetch'

/** Which message went out: a reset for an account with a password, a first-time set link otherwise. */
export type PasswordEmailKind = 'reset' | 'set'

export async function postPasswordEmailRequest(
  path: string,
  body: Record<string, unknown>
): Promise<{ kind: PasswordEmailKind }> {
  const data = await postJson<{ kind?: PasswordEmailKind }>(path, body)
  return { kind: data.kind === 'set' ? 'set' : 'reset' }
}
