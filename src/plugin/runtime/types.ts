import type { BetterAuthOptions } from 'better-auth'
import type { BetterAuthHostOptions } from '../../better-auth/config/types'
import type { AdvisoryLock } from '../../database/postgres/types'
import type { PasswordEmailSender } from '../../shared/email/password-email-audit'
import type { AccessSuiteAuditEvent } from '../config/types'

/** Internal per-Payload capabilities assembled by the instance-bound composition root. */
export type HostRuntimeDeps = {
  database: BetterAuthOptions['database']
  getPayload: () => Promise<any>
  withAdvisoryLocks: <T>(locks: readonly AdvisoryLock[], fn: () => Promise<T>) => Promise<T>
  dbNow: () => Promise<Date>
  consumeRateLimit: (args: {
    key: string
    limit: number
    windowMs: number
  }) => Promise<{ allowed: boolean; retryAfter?: number | null }>
  resetRateLimit: (key: string) => Promise<void>
  baseURL: string
  /** Payload `routes.admin` — used for auth error → login redirect. */
  adminRoute: string
  trustedOrigins: string[]
  /** Resolved invitation token lifetime in seconds. */
  invitationExpiresIn: number
  clientIpHeader?: string
  appName: string
  betterAuthOptions: BetterAuthHostOptions
  sendInviteEmail: (args: { to: string; inviteUrl: string; expiresAt: Date }) => Promise<void>
  sendResetEmail: (args: { to: string; resetUrl: string; expiresAt: Date }) => Promise<void>
  sendSetPasswordEmail: (args: {
    to: string
    setPasswordUrl: string
    expiresAt: Date
  }) => Promise<void>
  sendLoginOtpEmail: (args: { to: string; otp: string; expiresInMinutes: number }) => Promise<void>
  loginOtp: {
    enabled: boolean
  }
  authMethods: {
    emailAndPassword: boolean
    loginOtp: boolean
  }
  nativePasswordEmail?: { reset: PasswordEmailSender; set: PasswordEmailSender }
  onAudit?: (event: AccessSuiteAuditEvent) => void
}
