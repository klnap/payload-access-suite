import type { AuthUsersFacade } from '../../../../../better-auth/auth-users'
import type { HostRuntimeDeps } from '../../../../../plugin/runtime/types'
import type {
  PasswordEmailAudit,
  PasswordEmailInput,
} from '../../../../../shared/email/password-email-audit'
import { type AuthLike, issuePasswordEmailToken } from './issue-password-email'
import {
  loadActiveUserForPasswordEmail,
  resolvePasswordEmailRedirect,
  userHasCredentialAccount,
} from './password-email-user'

export function createSendPasswordReset(
  host: HostRuntimeDeps,
  facade: AuthUsersFacade,
  auth: AuthLike
) {
  return async function sendPasswordReset(
    args: PasswordEmailInput,
    audit?: PasswordEmailAudit
  ): Promise<{ ok: true }> {
    const user = await loadActiveUserForPasswordEmail(host, args.userId)

    if (!(await userHasCredentialAccount(facade, auth, args.userId))) {
      throw new Error('no credential')
    }

    await issuePasswordEmailToken({
      auth,
      userId: args.userId,
      prefix: 'reset-password:',
      operation: 'GENERIC_RESET',
      redirect: resolvePasswordEmailRedirect(host, 'reset', args.redirectTo),
      send: ({ url, expiresAt }) =>
        host.sendResetEmail({ to: user.email, resetUrl: url, expiresAt }),
    })

    host.onAudit?.({
      type: 'password_reset_requested',
      userId: args.userId,
      actor: audit?.actor ?? null,
      channel: audit?.channel ?? 'server',
    })

    return { ok: true }
  }
}
