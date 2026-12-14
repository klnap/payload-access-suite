export const DEFAULT_INVITATION_EXPIRES_IN = 86_400

const MAX_DATE_MS = 8_640_000_000_000_000

export function resolveInvitationExpiresIn(expiresIn?: number): number {
  const resolved = expiresIn ?? DEFAULT_INVITATION_EXPIRES_IN
  const maxLifetimeSeconds = Math.floor((MAX_DATE_MS - Date.now()) / 1000)
  if (!Number.isSafeInteger(resolved) || resolved <= 0 || resolved > maxLifetimeSeconds) {
    throw new Error(
      'accessSuite: invitations.expiresIn must be a positive integer number of seconds within the supported date range'
    )
  }
  return resolved
}

export function createInvitationExpiresAt(now: Date, expiresIn: number): Date {
  const nowMs = now.getTime()
  const durationMs = expiresIn * 1000
  const expiresAtMs = nowMs + durationMs
  if (
    !Number.isSafeInteger(nowMs) ||
    !Number.isSafeInteger(expiresIn) ||
    expiresIn <= 0 ||
    !Number.isSafeInteger(durationMs) ||
    !Number.isSafeInteger(expiresAtMs) ||
    expiresAtMs < -MAX_DATE_MS ||
    expiresAtMs > MAX_DATE_MS
  ) {
    throw new Error('accessSuite: invitationExpiresIn produces an invalid expiration date')
  }
  return new Date(expiresAtMs)
}
