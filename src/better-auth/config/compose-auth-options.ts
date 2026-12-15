import type { BetterAuthOptions } from 'better-auth'
import { betterAuth } from 'better-auth'
import { APIError } from 'better-auth/api'
import { nextCookies } from 'better-auth/next-js'
import { bearer, twoFactor } from 'better-auth/plugins'
import { newId } from '../../core/identity/ids'
import { PASSWORD_MIN_LENGTH } from '../../core/identity/password-policy'
import {
  LOGIN_OTP_LENGTH,
  LOGIN_OTP_RESEND_SECONDS,
} from '../../modules/auth/methods/email-and-password/config/login-otp.config'
import { resolveLoginOtpRecipient } from '../../modules/auth/methods/email-and-password/services/resolve-login-otp-recipient'
import type { InvitationsApi } from '../../modules/invitations'
import type { HostRuntimeDeps } from '../../plugin/runtime/types'
import { normalizeEmail } from '../../shared/email/rendering/email'
import { ACCESS_SUITE_AUTH_API_BASE_PATH } from '../../shared/paths/auth-api-path'
import { ACCESS_SUITE_AUTH_ROUTES } from '../../shared/paths/auth-routes'
import { adminLoginUrl } from '../auth-login-errors'
import { unprefixedSessionCookies } from '../cookie-names'
import { pasCorePlugin } from '../core-plugin'
import { buildDatabaseHooks } from '../hooks'
import { createLoginOtpEnforcement } from '../login-otp-enforcement'
import { createBetterAuthRateLimitStorage } from '../persistence/payload/rate-limit'
import {
  ACCOUNT_ADDITIONAL_FIELDS,
  SESSION_ADDITIONAL_FIELDS,
  VERIFICATION_ADDITIONAL_FIELDS,
} from '../persistence/payload/schema-fields'
import { sessionDtoPlugin } from '../session-dto-plugin'
import { LOGIN_OTP_ALLOWED_ATTEMPTS, LOGIN_OTP_EXPIRES_MINUTES } from './login-otp-policy'
import { validateSessionPolicy } from './session-policy'

export type ComposedAuth = ReturnType<typeof betterAuth>

/** Trusted-device window for login OTP (seconds). Opt-in per sign-in; 14 days at most. */
const LOGIN_TRUST_DEVICE_MAX_AGE_SECONDS = 60 * 60 * 24 * 14

/** Codes one account may have mailed per hour, on top of the per-IP window. */
const LOGIN_OTP_SENDS_PER_HOUR = 5
/** Failed code submissions shared across every challenge for one account. */
const LOGIN_OTP_ACCOUNT_FAILURES = 10
const LOGIN_OTP_ACCOUNT_FAILURE_WINDOW_MS = 15 * 60 * 1000

function loginOtpFailureKey(userId: string): string {
  return `login-otp-verify-account:${userId}`
}

/** Per-client limits on the OTP endpoints. Windows are seconds. Paths are Better Auth's internal routes. */
const LOGIN_OTP_RATE_LIMIT_RULES = {
  [ACCESS_SUITE_AUTH_ROUTES.betterAuth.twoFactorSendOtp]: {
    window: LOGIN_OTP_RESEND_SECONDS,
    max: 1,
  },
  [ACCESS_SUITE_AUTH_ROUTES.betterAuth.twoFactorVerifyOtp]: { window: 60, max: 5 },
}

export function createDefaultSendReset(
  host: Pick<HostRuntimeDeps, 'baseURL' | 'adminRoute' | 'betterAuthOptions' | 'sendResetEmail'>
): NonNullable<NonNullable<BetterAuthOptions['emailAndPassword']>['sendResetPassword']> {
  return async ({ user, token }) => {
    const resetUrl = new URL(
      `${host.baseURL.replace(/\/$/, '')}${host.adminRoute.replace(/\/$/, '')}/reset-password`
    )
    resetUrl.searchParams.set('token', token)
    const resetPasswordTokenExpiresIn =
      host.betterAuthOptions.emailAndPassword?.resetPasswordTokenExpiresIn ?? 3600
    await host.sendResetEmail({
      to: normalizeEmail(user.email),
      resetUrl: resetUrl.href,
      expiresAt: new Date(Date.now() + resetPasswordTokenExpiresIn * 1000),
    })
  }
}

/**
 * Merge host Better Auth options with Payload-derived + package hard rules.
 */
export function composeBetterAuthOptions(args: {
  host: HostRuntimeDeps
  acceptInvite: InvitationsApi['accept']
  jsonWithInviteFlowHeaders: (body: Record<string, unknown>, init?: ResponseInit) => Response
  completeSetPassword: (args: { token: string; password: string }) => Promise<unknown>
  getAuthContext: () => {
    $context: Promise<{
      secret: string
      createAuthCookie: (cookieName: string) => { name: string }
      internalAdapter: {
        findVerificationValue: (id: string) => Promise<{
          value: string
          invitationId?: string
          pasSessionGeneration?: string | null
        } | null>
      }
    }>
  }
  getAuthHandler: () => (request: Request) => Response | Promise<Response>
}): BetterAuthOptions {
  const { host } = args
  const user = host.betterAuthOptions
  const failedOtpDeliveries = new WeakMap<Request, APIError>()
  const loginErrorUrl = adminLoginUrl(host)
  const sessionPolicy = validateSessionPolicy(user.session)

  const emailEnabled = user.emailAndPassword?.enabled !== false

  const userPlugins = Array.isArray(user.plugins) ? [...user.plugins] : []

  // Strip keys we overwrite so spread does not fight us. Social providers stay stripped: Access Suite offers no social sign-in.
  const {
    emailAndPassword: _e,
    socialProviders: _s,
    session: _sess,
    account: _acc,
    user: _user,
    plugins: _p,
    advanced: _adv,
    rateLimit: _rl,
    onAPIError: _err,
    logger: userLogger,
    ...userRest
  } = user

  const loggerOpts = userLogger && typeof userLogger === 'object' ? { ...userLogger } : {}
  const prevLog =
    'log' in loggerOpts && typeof loggerOpts.log === 'function'
      ? loggerOpts.log.bind(loggerOpts)
      : undefined

  const options: BetterAuthOptions = {
    ...userRest,
    appName: host.appName,
    baseURL: host.baseURL,
    basePath: ACCESS_SUITE_AUTH_API_BASE_PATH,
    secret: user.secret,
    database: host.database,
    trustedOrigins: host.trustedOrigins,
    // session.create.before abort → BA logger.error("Failed to create session").
    // Expected (inactive / gated) — same severity as invalid password.
    logger: {
      ...loggerOpts,
      log(level, message, ...args) {
        let lvl = level
        let msg = message
        if (lvl === 'error' && msg === 'Failed to create session') {
          lvl = 'warn'
          msg = 'Sign-in denied'
        }
        if (prevLog) {
          prevLog(lvl, msg, ...args)
          return
        }
        const line = `${new Date().toISOString()} ${lvl.toUpperCase()} [Better Auth]: ${msg}`
        // biome-ignore lint/suspicious/noConsole: fallback logger when the host provides none
        if (lvl === 'error') console.error(line, ...args)
        // biome-ignore lint/suspicious/noConsole: fallback logger when the host provides none
        else if (lvl === 'warn') console.warn(line, ...args)
        // biome-ignore lint/suspicious/noConsole: fallback logger when the host provides none
        else console.log(line, ...args)
      },
    },
    advanced: {
      ...user.advanced,
      ...(host.clientIpHeader ? { ipAddress: { ipAddressHeaders: [host.clientIpHeader] } } : {}),
      database: {
        ...user.advanced?.database,
        generateId: () => newId(),
        // The Auth Store is Payload's schema; Better Auth has no table of its own to check.
        validateSchema: false,
      },
      crossSubDomainCookies: { enabled: false },
      cookies: unprefixedSessionCookies(user.advanced?.cookies),
    },
    user: {
      ...user.user,
      // `name` is derived by the Auth Store adapter from the Payload `firstName` and `lastName`.
      fields: { ...user.user?.fields },
      changeEmail: { enabled: false },
      deleteUser: { enabled: false },
      additionalFields: { ...user.user?.additionalFields },
    },
    session: {
      storeSessionInDatabase: true,
      preserveSessionInDatabase: false,
      cookieCache: { enabled: false },
      deferSessionRefresh: true,
      disableSessionRefresh: false,
      ...user.session,
      expiresIn: sessionPolicy.expiresIn,
      updateAge: sessionPolicy.updateAge,
      freshAge: sessionPolicy.freshAge,
      additionalFields: {
        ...user.session?.additionalFields,
        ...SESSION_ADDITIONAL_FIELDS,
      },
    },
    emailAndPassword: emailEnabled
      ? {
          revokeSessionsOnPasswordReset: true,
          ...user.emailAndPassword,
          enabled: true,
          disableSignUp: true,
          // Enforce Access Suite password policy floor (host cannot lower below this).
          minPasswordLength: PASSWORD_MIN_LENGTH,
          sendResetPassword:
            user.emailAndPassword?.sendResetPassword ?? createDefaultSendReset(host),
        }
      : { enabled: false },
    verification: {
      // Hashed by default. Keep 2FA / trust-device plain so prefix guards + OTP hooks work.
      // Password reset/set identifiers are hashed (token not recoverable from DB alone).
      storeIdentifier: {
        default: 'hashed',
        overrides: {
          '2fa-': 'plain',
          'trust-device-': 'plain',
        },
      },
      additionalFields: VERIFICATION_ADDITIONAL_FIELDS,
    },
    account: {
      ...user.account,
      // Account linking exists for social providers only; credential accounts never link implicitly.
      accountLinking: { enabled: false },
      additionalFields: {
        ...user.account?.additionalFields,
        ...ACCOUNT_ADDITIONAL_FIELDS,
      },
    },
    databaseHooks: buildDatabaseHooks({
      host,
    }) as NonNullable<BetterAuthOptions['databaseHooks']>,
    rateLimit: {
      enabled: true,
      ...user.rateLimit,
      // Stricter than Better Auth's `/two-factor/*` default (3 per 10s). Applies only when login OTP is on.
      customRules: {
        ...user.rateLimit?.customRules,
        ...(host.loginOtp.enabled ? LOGIN_OTP_RATE_LIMIT_RULES : {}),
      },
      // Better Auth's endpoint limits and Access Suite's own share one atomic table.
      customStorage: createBetterAuthRateLimitStorage(host.consumeRateLimit),
    },
    onAPIError: {
      ...user.onAPIError,
      errorURL: user.onAPIError?.errorURL ?? loginErrorUrl,
      onError: (error, ctx) => {
        void host.onAudit?.({ type: 'ba-api-error', message: String(error) })
        void user.onAPIError?.onError?.(error, ctx)
      },
    },
    plugins: [
      ...userPlugins,
      bearer(),
      ...(host.loginOtp.enabled
        ? [
            // Must precede `twoFactor()`: it marks the in-flight sign-in as two-factor before BA issues the challenge.
            createLoginOtpEnforcement(),
            twoFactor({
              totpOptions: { disable: true },
              // Trusted device is opt-in per sign-in (`trustDevice` on verify); 14 days at most.
              trustDeviceMaxAge: LOGIN_TRUST_DEVICE_MAX_AGE_SECONDS,
              // A challenge lives as long as one code. Attempts are counted per code, so a longer
              // challenge would let a client with the password request more codes and guess more.
              twoFactorCookieMaxAge: LOGIN_OTP_EXPIRES_MINUTES * 60,
              otpOptions: {
                digits: LOGIN_OTP_LENGTH,
                storeOTP: 'hashed',
                allowedAttempts: LOGIN_OTP_ALLOWED_ATTEMPTS,
                period: LOGIN_OTP_EXPIRES_MINUTES,
                sendOTP: async ({ user, otp }, ctx) => {
                  try {
                    // Reaching this point takes the correct password. Cap codes per account, because
                    // per-IP limits are only as strong as the client address Better Auth can trust.
                    const sent = await host.consumeRateLimit({
                      key: `login-otp-send:${user.id}`,
                      limit: LOGIN_OTP_SENDS_PER_HOUR,
                      windowMs: 60 * 60 * 1000,
                    })
                    if (!sent.allowed) {
                      if (ctx?.request)
                        failedOtpDeliveries.set(
                          ctx.request,
                          APIError.from('TOO_MANY_REQUESTS', {
                            code: 'LOGIN_OTP_SEND_LIMIT',
                            message: 'Too many codes requested. Try again later.',
                          })
                        )
                      return
                    }
                    // Recipient comes from the Payload user by id, never from request input.
                    const to = await resolveLoginOtpRecipient(host.getPayload, user.id, null)
                    if (!to) throw new Error('No eligible OTP recipient')
                    await host.sendLoginOtpEmail({
                      to,
                      otp,
                      expiresInMinutes: LOGIN_OTP_EXPIRES_MINUTES,
                    })
                  } catch {
                    if (ctx?.request)
                      failedOtpDeliveries.set(
                        ctx.request,
                        APIError.from('SERVICE_UNAVAILABLE', {
                          code: 'OTP_DELIVERY_FAILED',
                          message: 'Unable to send a sign-in code. Try again later.',
                        })
                      )
                  }
                },
              },
            }),
          ]
        : []),
      sessionDtoPlugin(host),
      pasCorePlugin({
        otpDeliveryError: (request) => failedOtpDeliveries.get(request),
        acceptInvite: args.acceptInvite,
        jsonWithInviteFlowHeaders: args.jsonWithInviteFlowHeaders,
        completeSetPassword: args.completeSetPassword,
        authMethods: host.authMethods,
        baseURL: host.baseURL,
        adminRoute: host.adminRoute,
        basePath: ACCESS_SUITE_AUTH_API_BASE_PATH,
        getAuthHandler: args.getAuthHandler,
        getAuthContext: args.getAuthContext,
        consumeLoginOtpAccountAttempt: async (userId) =>
          host.consumeRateLimit({
            key: loginOtpFailureKey(userId),
            limit: LOGIN_OTP_ACCOUNT_FAILURES,
            windowMs: LOGIN_OTP_ACCOUNT_FAILURE_WINDOW_MS,
          }),
        resetLoginOtpAccountAttempts: (userId) => host.resetRateLimit(loginOtpFailureKey(userId)),
      }),
      // After all plugins with `hooks.after` — forwards Set-Cookie into Next.js `cookies()`.
      nextCookies(),
    ],
  }

  return options
}

export function createPrivateAuth(options: BetterAuthOptions): ComposedAuth {
  return betterAuth(options)
}
