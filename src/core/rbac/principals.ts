/** Slug of the collection that holds independent API token principals. */
export const API_TOKENS_COLLECTION_SLUG = 'api-tokens' as const
export const API_TOKEN_PRINCIPAL_MARKER = 'accessSuiteApiTokenPrincipal' as const

/** An authenticated API token, as opposed to a signed-in person. */
export function isApiTokenPrincipal(user: unknown): boolean {
  return (
    (user as { collection?: unknown; accessSuiteApiTokenPrincipal?: unknown } | null | undefined)
      ?.collection === API_TOKENS_COLLECTION_SLUG &&
    (user as { accessSuiteApiTokenPrincipal?: unknown } | null | undefined)
      ?.accessSuiteApiTokenPrincipal === true
  )
}

export function deriveApiTokenStatus(args: {
  revokedAt?: unknown
  expiresAt?: unknown
  now?: Date
}): 'active' | 'expired' | 'revoked' {
  if (args.revokedAt != null) return 'revoked'
  const expiresAt =
    args.expiresAt instanceof Date
      ? args.expiresAt
      : typeof args.expiresAt === 'string'
        ? new Date(args.expiresAt)
        : null
  if (expiresAt && !Number.isNaN(expiresAt.getTime()) && expiresAt <= (args.now ?? new Date())) {
    return 'expired'
  }
  return 'active'
}
