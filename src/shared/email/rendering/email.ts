/** ASCII lowercase + trim only (not RFC canonical) */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}
