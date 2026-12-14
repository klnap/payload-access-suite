import type { AuthUsersFacade } from '../../../../../better-auth/auth-users'
import type { HostRuntimeDeps } from '../../../../../plugin/runtime/types'
import type { PasswordEmailSender } from '../../../../../shared/email/password-email-audit'
import { normalizeEmail } from '../../../../../shared/email/rendering/email'
import { findActiveUserIdByEmail } from './password-email-user'

type AuthLike = {
  $context: Promise<{
    internalAdapter: {
      findAccounts: (userId: string) => Promise<Array<{ providerId?: string }>>
    }
  }>
}

/** Fixed id that matches no user; used only to run the lookup on the unknown-address path. */
const UNKNOWN_USER_ID = 'payload-access-suite-unknown-user'

/**
 * Credential lookup with fixed work: both reads run on every call, so an account with a password
 * and an address with no account do the same database reads.
 */
async function hasCredentialAccountFixedWork(
  facade: AuthUsersFacade,
  auth: AuthLike,
  userId: string
): Promise<boolean> {
  const credential = await facade.findCredentialAccount(userId)
  const ctx = await auth.$context
  const accounts = await ctx.internalAdapter.findAccounts(userId)
  return Boolean(credential) || accounts.some((row) => row.providerId === 'credential')
}

export function createRequestPasswordEmail(
  host: HostRuntimeDeps,
  facade: AuthUsersFacade,
  auth: AuthLike,
  deps: {
    sendPasswordReset: PasswordEmailSender
    sendSetPassword: PasswordEmailSender
  }
) {
  async function run(args: { email: string; sourceAddress?: string }) {
    const email = normalizeEmail(args.email.trim())
    if (!email) return { ok: true as const }

    // Throttles run before any account lookup. Over a limit the response stays identical and
    // no mail is sent, so throttling never reveals whether the account exists.
    // Per source: bounds how many different addresses one client can make us email.
    // No trusted address (no host `throttling.sourceAddress`, or it returned undefined) skips this
    // per-source limit, so only the per-address limit below applies to that request.
    if (args.sourceAddress) {
      const bySource = await host.consumeRateLimit({
        key: `pwd-src:${args.sourceAddress}`,
        limit: 20,
        windowMs: 60 * 60 * 1000,
      })
      if (!bySource.allowed) return { ok: true as const }
    }
    // Per address: bounds mail to one inbox. Each counted request delivers a link and the newest link stays
    // valid, so the owner is not locked out. Past the limit requests are dropped silently for the rest of the
    // window, so a third party can delay (not prevent) recovery mail for an address; the administrator-initiated
    // reset is not limited here.
    const rate = await host.consumeRateLimit({
      key: `pwd-email:${email}`,
      limit: 5,
      windowMs: 60 * 60 * 1000,
    })
    if (!rate.allowed) return { ok: true as const }

    const userId = await findActiveUserIdByEmail(host, email)
    if (!userId) {
      // Same fixed-work lookup as the existing-account path, result discarded, so DB work does not reveal existence.
      await hasCredentialAccountFixedWork(facade, auth, UNKNOWN_USER_ID)
      return { ok: true as const }
    }

    const audit = { actor: null, channel: 'self_service' as const }
    // Not awaited: the response must not reveal mail latency or failure. Errors are logged without
    // the address, token or link. shortcut: the send starts in-request on the existing path only;
    // upgrade with a queued job if that gap matters.
    const send = (await hasCredentialAccountFixedWork(facade, auth, userId))
      ? deps.sendPasswordReset({ userId }, audit)
      : deps.sendSetPassword({ userId }, audit)
    send.catch((err: unknown) => {
      const kind = err instanceof Error ? err.name : 'unknown'
      // biome-ignore lint/suspicious/noConsole: background send has no request to report to
      console.error(`[payload-access-suite] password email send failed: ${kind}`)
    })

    return { ok: true as const }
  }

  return run
}
