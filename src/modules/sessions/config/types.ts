/** Better Auth session policy, with durations expressed in seconds. */
export type SessionOptions = {
  /** Maximum persisted session lifetime. Default: 604800 seconds. */
  expiresIn?: number
  /** Minimum interval between session refreshes. Default: 86400 seconds. */
  updateAge?: number
  /** Age after which sensitive operations require a fresh session. Default: 86400 seconds. */
  freshAge?: number
}
