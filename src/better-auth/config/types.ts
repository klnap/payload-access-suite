import type { BetterAuthOptions } from 'better-auth'

type BetterAuthOwnedKeys =
  | 'appName'
  | 'baseURL'
  | 'basePath'
  | 'trustedOrigins'
  | 'database'
  | 'databaseHooks'

/** @internal — composed from Payload's server and database configuration. */
export type BetterAuthHostOptions = Omit<BetterAuthOptions, BetterAuthOwnedKeys> & {
  secret: string
}
