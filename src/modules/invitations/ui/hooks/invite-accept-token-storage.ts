const ACCEPTED_KEY = 'access-invite-accepted'

/** Invite tokens are 32 random bytes encoded as unpadded base64url (43 characters). */
const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

/** Reads the single `token` query parameter. Missing, empty, malformed or duplicate values yield null. */
export function readInviteTokenFromQuery(search: string): string | null {
  const values = new URLSearchParams(search).getAll('token')
  const token = values.length === 1 ? values[0] : undefined
  return token !== undefined && INVITE_TOKEN_PATTERN.test(token) ? token : null
}

export function markInviteAccepted(): void {
  try {
    sessionStorage.setItem(ACCEPTED_KEY, '1')
  } catch {
    // sessionStorage blocked — the current page still shows the completed state
  }
}

export function readInviteAccepted(): boolean {
  try {
    return sessionStorage.getItem(ACCEPTED_KEY) === '1'
  } catch {
    return false
  }
}

export function clearInviteAccepted(): void {
  try {
    sessionStorage.removeItem(ACCEPTED_KEY)
  } catch {
    // ignore
  }
}
