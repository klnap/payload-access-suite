import { hkdfSync } from 'node:crypto'
import type { BetterAuthHostOptions } from '../../better-auth/config/types'
import { PAS_PREFIX } from '../../core/identity/namespace'
import { resolveLoginOtpFromOptions } from '../../modules/auth/methods/email-and-password/config/login-otp.config'
import type { AccessSuiteConfig } from './types'

export type ResolvedAuthMethods = {
  emailAndPassword: boolean
  loginOtp: boolean
}

export function deriveSecret(payloadSecret: unknown): string {
  if (typeof payloadSecret !== 'string' || payloadSecret.length < 32 || !/\S/.test(payloadSecret)) {
    throw new Error(
      'accessSuite: automatic secret derivation requires a non-blank Payload config.secret of at least 32 characters; generate one with openssl rand -hex 32 or configure accessSuite({ secret }) to keep your existing Payload secret'
    )
  }
  // Keep the label and encoding stable across releases: changing them rotates every derived credential.
  return Buffer.from(hkdfSync('sha256', payloadSecret, '', `${PAS_PREFIX}:secret:v1`, 32)).toString(
    'base64url'
  )
}

/**
 * Better Auth prefers an environment keyring over the secret it is given, so it would sign sessions with a key that
 * is neither the configured nor the derived Access Suite secret, and rotating the configured secret would not
 * rotate session signing. Refuse to start rather than run with two signing roots.
 */
export function assertNoUpstreamKeyring(env: Record<string, string | undefined>): void {
  if (env.BETTER_AUTH_SECRETS) {
    throw new Error(
      'accessSuite: BETTER_AUTH_SECRETS would override the Access Suite secret for session signing; remove the upstream keyring from this process'
    )
  }
}

export function resolveAuthMethods(options: Pick<AccessSuiteConfig, 'auth'>): ResolvedAuthMethods {
  const loginOtp = resolveLoginOtpFromOptions(options)
  return {
    emailAndPassword: true,
    loginOtp: loginOtp.enabled,
  }
}

/** Map public plugin config → internal auth engine options. */
export function toBetterAuthHostOptions(
  options: AccessSuiteConfig & { secret: string }
): BetterAuthHostOptions {
  return {
    secret: options.secret,
    emailAndPassword: { enabled: true },
    ...(options.session ? { session: options.session } : undefined),
  }
}
