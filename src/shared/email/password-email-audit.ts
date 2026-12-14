import type { AuditAttribution } from '../../core/identity/audit-attribution'

export type PasswordEmailInput = {
  userId: string
  redirectTo?: string
}

export type PasswordEmailAudit = {
  actor: AuditAttribution | null
  channel: 'self_service' | 'admin' | 'server'
}

export type PasswordEmailSender = (
  args: PasswordEmailInput,
  audit?: PasswordEmailAudit
) => Promise<{ ok: true }>
