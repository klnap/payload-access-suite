import type { Payload } from 'payload'
import { createPayloadAuthAdapter } from '../../better-auth/persistence/payload/index'
import {
  createConsumeRateLimit,
  createResetRateLimit,
} from '../../better-auth/persistence/payload/rate-limit'
import {
  createDbNow,
  createDedicatedLockPool,
  createWithAdvisoryLocks,
  extractPool,
  type PgPool,
  resolveTrustedOrigins,
} from '../../database/postgres/pg-host'
import { resolveLoginOtpFromOptions } from '../../modules/auth/methods/email-and-password/config/login-otp.config'
import { resolveInvitationExpiresIn } from '../../modules/invitations/domain/invitation-ttl'
import { resolveUsersSlugFromPayload } from '../../payload/collections/resolve-users-slug'
import { deliverPayloadEmail } from '../../shared/email/delivery/deliver-payload-email'
import { resolveAuthMethods, toBetterAuthHostOptions } from '../config/resolve-auth-config'
import type { AccessSuiteConfig } from '../config/types'
import {
  renderInvitationEmail,
  renderLoginOtpEmail,
  renderResetPasswordEmail,
  renderSetPasswordEmail,
} from '../email/render-transactional-emails'
import type { HostRuntimeDeps } from './types'

export type BuiltHost = HostRuntimeDeps & {
  payloadPool: PgPool
  lockPool: PgPool
}

export function buildHostFromPayload(
  payload: Payload,
  opts: AccessSuiteConfig & { secret: string }
): BuiltHost {
  const payloadPool = extractPool(payload)
  const lockPool = createDedicatedLockPool(payloadPool)
  const baseURL = payload.config.serverURL
  if (!baseURL) {
    throw new Error('payload-access-suite: payload.config.serverURL is required')
  }

  const appName =
    (typeof payload.config.admin?.meta?.title === 'string' && payload.config.admin.meta.title) ||
    'Payload'

  const loginOtp = resolveLoginOtpFromOptions(opts)
  const authMethods = resolveAuthMethods(opts)
  const getPayload = async () => payload

  return {
    payloadPool,
    lockPool,
    database: createPayloadAuthAdapter({
      payload,
      usersSlug: resolveUsersSlugFromPayload(payload),
    }),
    getPayload,
    withAdvisoryLocks: createWithAdvisoryLocks(lockPool),
    dbNow: createDbNow(payloadPool),
    consumeRateLimit: createConsumeRateLimit(payload),
    resetRateLimit: createResetRateLimit(payload),
    baseURL,
    adminRoute: payload.config.routes?.admin ?? '/admin',
    trustedOrigins: resolveTrustedOrigins(payload.config),
    invitationExpiresIn: resolveInvitationExpiresIn(
      typeof opts.invitations === 'object' ? opts.invitations.expiresIn : undefined
    ),
    appName,
    betterAuthOptions: toBetterAuthHostOptions(opts),
    onAudit: opts.onAudit,
    sendInviteEmail: async ({ to, inviteUrl, expiresAt }) => {
      await deliverPayloadEmail(payload, {
        to,
        ...(await renderInvitationEmail({
          payload,
          options: opts,
          to,
          inviteUrl,
          expiresAt,
          appName,
        })),
      })
    },
    sendResetEmail: async ({ to, resetUrl, expiresAt }) => {
      await deliverPayloadEmail(payload, {
        to,
        ...(await renderResetPasswordEmail({
          payload,
          options: opts,
          to,
          resetUrl,
          expiresAt,
          appName,
        })),
      })
    },
    sendSetPasswordEmail: async ({ to, setPasswordUrl, expiresAt }) => {
      await deliverPayloadEmail(payload, {
        to,
        ...(await renderSetPasswordEmail({
          payload,
          options: opts,
          to,
          setPasswordUrl,
          expiresAt,
          appName,
        })),
      })
    },
    sendLoginOtpEmail: async ({ to, otp, expiresInMinutes }) => {
      await deliverPayloadEmail(payload, {
        to,
        ...(await renderLoginOtpEmail({
          payload,
          options: opts,
          to,
          otp,
          expiresInMinutes,
          appName,
        })),
      })
    },
    loginOtp,
    authMethods,
    clientIpHeader: opts.rateLimit?.clientIpHeader,
  }
}
