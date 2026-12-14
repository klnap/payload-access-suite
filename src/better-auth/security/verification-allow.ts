/** Verification rows owned by Better Auth (2FA challenge, trust device). */
export function isBetterAuthManagedVerification(data: Record<string, unknown>): boolean {
  const identifier = String(data.identifier ?? '')
  return identifier.startsWith('2fa-') || identifier.startsWith('trust-device-')
}
