export type SessionView = {
  /** Opaque session row id. Used for revoke; never the bearer token itself. */
  id: string
  expiresAt: string
  createdAt: string
  updatedAt: string
  ipAddress: string | null
  userAgent: string | null
  deviceLabel: string
  browserLabel: string
  osLabel: string
  isCurrent: boolean
}
