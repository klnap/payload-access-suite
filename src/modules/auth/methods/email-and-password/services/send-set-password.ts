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

export function createSendSetPassword(
  host: HostRuntimeDeps,
  facade: AuthUsersFacade,
  auth: AuthLike
) {
  return async function sendSetPassword(
    args: PasswordEmailInput,
    audit?: PasswordEmailAudit
  ): Promise<{ ok: true }> {
    const user = await loadActiveUserForPasswordEmail(host, args.userId)

    if (await userHasCredentialAccount(facade, auth, args.userId)) {
      throw new Error('credential already exists')
    }

    await issuePasswordEmailToken({
      auth,
      userId: args.userId,
      prefix: 'set-password:',
      operation: 'SET_PASSWORD_EMAIL',
      redirect: resolvePasswordEmailRedirect(host, 'set', args.redirectTo),
      send: ({ url, expiresAt }) =>
        host.sendSetPasswordEmail({ to: user.email, setPasswordUrl: url, expiresAt }),
    })

    host.onAudit?.({
      type: 'set_password_requested',
      userId: args.userId,
      actor: audit?.actor ?? null,
      channel: audit?.channel ?? 'server',
    })

    return { ok: true }
  }
}
