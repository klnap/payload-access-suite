import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthEndpoint, createAuthMiddleware } from 'better-auth/api'
import * as z from 'zod'
import { isStrongPassword, passwordPolicyMessage } from '../core/identity/password-policy'
import type { InvitationsApi } from '../modules/invitations'
import { runWithInternalOperation } from '../payload/context/operation-als'
import { ACCESS_SUITE_AUTH_ROUTES } from '../shared/paths/auth-routes'
import { buildLoginRedirectForAuthError } from './auth-login-errors'
import type { SessionGenerationBinding } from './auth-request-forward'
import { forwardAuthRequest } from './auth-request-forward'
import type { AuthMethodFlags } from './security/http-allowlist'
import { createAllowlistGate } from './security/http-allowlist'

type AuthHandler = (request: Request) => Response | Promise<Response>

function requireRequest(request: Request | undefined): Request | Response {
  if (request) return request
  return Response.json({ error: 'Bad Request' }, { status: 400 })
}

/**
 * Last Access Suite plugin before `nextCookies()`: HTTP METHOD+PATH allowlist + Access Suite routes.
 * Do not append other plugins after `nextCookies()` in compose-auth-options.
 */
export function pasCorePlugin(deps: {
  otpDeliveryError?: (request: Request) => APIError | undefined
  acceptInvite: InvitationsApi['accept']
  jsonWithInviteFlowHeaders: (body: Record<string, unknown>, init?: ResponseInit) => Response
  completeSetPassword: (args: { token: string; password: string }) => Promise<unknown>
  authMethods: AuthMethodFlags
  baseURL: string
  adminRoute: string
  basePath: string
  getAuthHandler: () => AuthHandler
  getAuthContext: () => {
    $context: Promise<{
      secret: string
      createAuthCookie: (cookieName: string) => { name: string }
      internalAdapter: {
        findVerificationValue: (id: string) => Promise<{
          value: string
          pasSessionGeneration?: string | null
        } | null>
      }
    }>
  }
  consumeLoginOtpAccountAttempt: (userId: string) => Promise<{
    allowed: boolean
    retryAfter?: number | null
  }>
  resetLoginOtpAccountAttempts: (userId: string) => Promise<void>
}): BetterAuthPlugin {
  const gate = createAllowlistGate(deps.authMethods)
  const forwardJson = (
    request: Request | undefined,
    targetPath: string,
    body: unknown,
    binding?: SessionGenerationBinding
  ) => {
    const req = requireRequest(request)
    if (req instanceof Response) return req
    return forwardAuthRequest(
      deps.getAuthHandler,
      req,
      targetPath,
      JSON.stringify(body ?? {}),
      binding
    )
  }

  const readOtpChallengeBinding = async (ctx: {
    getSignedCookie: (name: string, secret: string) => Promise<string | false | null>
  }): Promise<Extract<SessionGenerationBinding, { userId: string }>> => {
    const authContext = await deps.getAuthContext().$context
    const challengeCookie = authContext.createAuthCookie('two_factor')
    const challenge = await ctx.getSignedCookie(challengeCookie.name, authContext.secret)
    const record =
      typeof challenge === 'string'
        ? await authContext.internalAdapter.findVerificationValue(challenge)
        : null
    if (!record?.value || !record.pasSessionGeneration) {
      throw APIError.from('UNAUTHORIZED', {
        code: 'INVALID_TWO_FACTOR_COOKIE',
        message: 'Invalid two-factor challenge',
      })
    }
    return { userId: record.value, generation: record.pasSessionGeneration }
  }

  const endpoints: BetterAuthPlugin['endpoints'] = {
    inviteAccept: createAuthEndpoint(
      ACCESS_SUITE_AUTH_ROUTES.invitations.accept,
      {
        method: 'POST',
        body: z
          .object({
            invitationId: z.string().min(1),
            token: z.string().min(1),
            password: z
              .string()
              .optional()
              .refine((v) => v === undefined || v === '' || isStrongPassword(v), {
                message: passwordPolicyMessage(),
              }),
          })
          .strict(),
      },
      async (ctx) => {
        const rawPassword = ctx.body.password
        let result: unknown
        try {
          result = await deps.acceptInvite({
            invitationId: ctx.body.invitationId,
            token: ctx.body.token,
            password: rawPassword === undefined || rawPassword === '' ? undefined : rawPassword,
            request: ctx.request,
          })
        } catch (error) {
          ctx.context.logger.error('Invitation acceptance failed', error)
          return deps.jsonWithInviteFlowHeaders(
            {
              error: 'Unable to complete your request. Try again.',
              code: 'INVITATION_ACCEPT_FAILED',
            },
            { status: 500 }
          )
        }
        const error =
          result && typeof result === 'object' ? (result as { error?: unknown }).error : undefined
        if (typeof error === 'string') {
          if (error === 'invalid_password') {
            return deps.jsonWithInviteFlowHeaders(
              { error: passwordPolicyMessage(), code: 'INVALID_PASSWORD' },
              { status: 400 }
            )
          }
          const unavailable = ['invalid_token', 'invalid_invite', 'conflict'].includes(error)
          return deps.jsonWithInviteFlowHeaders(
            unavailable
              ? { error: 'Invitation unavailable', code: 'INVITATION_UNAVAILABLE' }
              : {
                  error: 'Unable to complete your request. Try again.',
                  code: 'INVITATION_ACCEPT_FAILED',
                },
            { status: unavailable ? 400 : 500 }
          )
        }
        return deps.jsonWithInviteFlowHeaders(result as Record<string, unknown>)
      }
    ),
    completeSetPassword: createAuthEndpoint(
      ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.setPassword,
      {
        method: 'POST',
        body: z
          .object({
            token: z.string().min(1),
            newPassword: z.string().refine(isStrongPassword, {
              message: passwordPolicyMessage(),
            }),
          })
          .strict(),
      },
      async (ctx) => {
        try {
          const result = await deps.completeSetPassword({
            token: ctx.body.token,
            password: ctx.body.newPassword,
          })
          return ctx.json(result as Record<string, unknown>)
        } catch {
          return ctx.json({ error: 'invalid_token' }, { status: 400 })
        }
      }
    ),
    requestPasswordResetCallbackBlocked: createAuthEndpoint(
      '/reset-password/:token',
      { method: 'GET' },
      async () => new Response('Not Found', { status: 404 })
    ),
    emailAndPasswordSignIn: createAuthEndpoint(
      ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.signIn,
      {
        method: 'POST',
        body: z.object({
          email: z.string().min(1),
          password: z.string().min(1),
          callbackURL: z.string().optional(),
          rememberMe: z.boolean().optional(),
        }),
      },
      async (ctx) =>
        forwardJson(ctx.request, ACCESS_SUITE_AUTH_ROUTES.betterAuth.signInEmail, ctx.body)
    ),
    emailAndPasswordResetPassword: createAuthEndpoint(
      ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.resetPassword,
      {
        method: 'POST',
        body: z
          .object({
            token: z.string().min(1),
            newPassword: z.string().refine(isStrongPassword, {
              message: passwordPolicyMessage(),
            }),
          })
          .strict(),
      },
      async (ctx) => {
        const token = ctx.body.token
        const authCtx = await deps.getAuthContext().$context
        const verification = await authCtx.internalAdapter.findVerificationValue(
          `reset-password:${token}`
        )
        const userId = verification?.value
        return runWithInternalOperation({ kind: 'GENERIC_RESET', userId }, async () =>
          forwardJson(ctx.request, ACCESS_SUITE_AUTH_ROUTES.betterAuth.resetPassword, ctx.body)
        )
      }
    ),
    loginOtpSend: createAuthEndpoint(
      ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.send,
      {
        method: 'POST',
        body: z
          .object({
            trustDevice: z.boolean().optional(),
          })
          .optional(),
      },
      async (ctx) => {
        const binding = await readOtpChallengeBinding(ctx)
        return forwardJson(
          ctx.request,
          ACCESS_SUITE_AUTH_ROUTES.betterAuth.twoFactorSendOtp,
          ctx.body ?? {},
          binding
        )
      }
    ),
    loginOtpVerify: createAuthEndpoint(
      ACCESS_SUITE_AUTH_ROUTES.emailAndPassword.loginOtp.verify,
      {
        method: 'POST',
        body: z
          .object({
            code: z.string().min(1),
            trustDevice: z.boolean().optional(),
          })
          .strict(),
      },
      async (ctx) => {
        const binding = await readOtpChallengeBinding(ctx)
        const userId = binding.userId

        if (userId) {
          const attempt = await deps.consumeLoginOtpAccountAttempt(userId)
          if (!attempt.allowed) {
            throw APIError.from('TOO_MANY_REQUESTS', {
              code: 'LOGIN_OTP_ACCOUNT_LOCKED',
              message: 'Too many verification attempts. Try again later.',
              ...(attempt.retryAfter ? { retryAfter: attempt.retryAfter } : undefined),
            })
          }
        }

        const response = await forwardJson(
          ctx.request,
          ACCESS_SUITE_AUTH_ROUTES.betterAuth.twoFactorVerifyOtp,
          ctx.body,
          binding
        )
        if (response.status === 200 && userId) {
          await deps.resetLoginOtpAccountAttempts(userId)
        }
        return response
      }
    ),
  }

  return {
    id: 'payload-access-suite-core',
    endpoints,
    hooks: {
      after: [
        {
          matcher: (ctx) => ctx.path === ACCESS_SUITE_AUTH_ROUTES.betterAuth.twoFactorSendOtp,
          handler: createAuthMiddleware(async (ctx) => {
            // Better Auth deliberately reports success when its delivery callback rejects.
            const error = ctx.request && deps.otpDeliveryError?.(ctx.request)
            if (error) throw error
          }),
        },
      ],
    },
    onRequest: async (request) => {
      const authErrorRedirect = buildLoginRedirectForAuthError({
        requestUrl: request.url,
        basePath: deps.basePath,
        baseURL: deps.baseURL,
        adminRoute: deps.adminRoute,
      })
      if (authErrorRedirect) return { response: authErrorRedirect }

      const denied = gate(request, deps.basePath)
      if (denied) return { response: denied }
      return { request }
    },
  }
}
