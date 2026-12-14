import type { AdminOptions } from '../../admin/footer/types'
import type { AuditAttribution } from '../../core/identity/audit-attribution'
import type { AuthOptions } from '../../modules/auth/config/types'
import type { InvitationOptions } from '../../modules/invitations/config/types'
import type { PermissionsOptions } from '../../modules/rbac/config/types'
import type { SessionOptions } from '../../modules/sessions/config/types'
import type { EmailOptions } from '../../shared/email/types'

/** Address resolution inputs. These callbacks/headers must only trust host-controlled proxies. */
export type RateLimitOptions = {
  /** Address for Access Suite's per-source password-email limit (20/hour); per-mailbox limits always apply. */
  sourceAddress?: (request: Request) => string | undefined
  /** Host-overwritten single-valued header used by Better Auth's own IP limits. */
  clientIpHeader?: string
}

/** Payload Access Suite plugin configuration. Minimal usage is `accessSuite({ secret })`. */
export type AccessSuiteConfig = {
  /** Independent Access Suite secret; minimum 32 characters. Defaults to a key derived from Payload's secret. */
  secret?: string
  /** Email/password remains enabled; configure its optional OTP and recovery behavior here. */
  auth?: AuthOptions
  /** Session lifetime and freshness policy, in seconds. */
  session?: SessionOptions
  /** Invitations default to enabled. `false` removes invitation routes and storage. */
  invitations?: boolean | InvitationOptions
  /** API Tokens default to enabled. `false` removes machine-principal token storage. */
  apiTokens?: boolean
  /** Authorization model and permission-matrix presentation. */
  permissions?: PermissionsOptions
  /** Access Suite-specific Admin extension points. Native Payload Admin settings remain in Payload config. */
  admin?: AdminOptions
  /** Access Suite transactional message rendering; Payload owns email delivery. */
  email?: EmailOptions
  /** Rate-limit address resolution. Proxy values must be overwritten by trusted infrastructure. */
  rateLimit?: RateLimitOptions
  /** Security lifecycle callback. Event payloads omit secrets and raw credentials. */
  onAudit?: (event: AccessSuiteAuditEvent) => void
}

export type AccessSuiteAuditEvent =
  | { type: 'ba-api-error'; message: string }
  | {
      type: 'password_reset_requested'
      userId: string
      actor: AuditAttribution | null
      channel: 'self_service' | 'admin' | 'server'
    }
  | {
      type: 'set_password_requested'
      userId: string
      actor: AuditAttribution | null
      channel: 'self_service' | 'admin' | 'server'
    }
  | { type: 'set_password_completed'; userId: string; actor: null }
