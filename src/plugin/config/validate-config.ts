import type { EmailAndPasswordOptions } from '../../modules/auth/config/types'
import { resolveLoginOtpFromOptions } from '../../modules/auth/methods/email-and-password/config/login-otp.config'
import { resolveInvitationExpiresIn } from '../../modules/invitations/domain/invitation-ttl'
import type { HostRuntimeDeps } from '../runtime/types'
import { toBetterAuthHostOptions } from './resolve-auth-config'
import type { AccessSuiteConfig } from './types'

const FORBIDDEN_IN_BETTER_AUTH = [
  'database',
  'baseURL',
  'basePath',
  'trustedOrigins',
  'appName',
  'databaseHooks',
] as const

export function assertNoForbiddenHostAuthKeys(betterAuthOptions: Record<string, unknown>): void {
  for (const key of FORBIDDEN_IN_BETTER_AUTH) {
    if (key in betterAuthOptions && betterAuthOptions[key] != null) {
      throw new Error(`payload-access-suite: reserved auth key "${key}" — derived from Payload`)
    }
  }
}

export { validateSessionPolicy } from '../../better-auth/config/session-policy'

import { validateSessionPolicy } from '../../better-auth/config/session-policy'

function validateAuthConfig(config: AccessSuiteConfig): void {
  if (
    config.auth !== undefined &&
    (!config.auth || typeof config.auth !== 'object' || Array.isArray(config.auth))
  ) {
    throw new Error('accessSuite: auth must be an object')
  }
  if (config.auth && Object.keys(config.auth).some((key) => key !== 'emailAndPassword')) {
    throw new Error(
      'accessSuite: unsupported authentication method; only emailAndPassword is currently supported'
    )
  }
  const rawEmailOptions = (config.auth as unknown as { emailAndPassword?: unknown } | undefined)
    ?.emailAndPassword
  if (
    rawEmailOptions === false ||
    (rawEmailOptions !== undefined &&
      (!rawEmailOptions || typeof rawEmailOptions !== 'object' || Array.isArray(rawEmailOptions)))
  ) {
    throw new Error('accessSuite: auth.emailAndPassword must be an object and cannot be disabled')
  }
  const emailOptions = rawEmailOptions as EmailAndPasswordOptions | undefined
  if ((emailOptions as unknown as { enabled?: unknown } | undefined)?.enabled !== undefined) {
    throw new Error('accessSuite: emailAndPassword cannot be disabled; remove its enabled property')
  }
  if (emailOptions && Object.keys(emailOptions).some((key) => key !== 'otp')) {
    throw new Error('accessSuite: auth.emailAndPassword contains an unsupported option')
  }
  if (emailOptions?.otp !== undefined && typeof emailOptions.otp !== 'boolean') {
    throw new Error('accessSuite: auth.emailAndPassword.otp must be a boolean')
  }
  if (
    config.session !== undefined &&
    (!config.session || typeof config.session !== 'object' || Array.isArray(config.session))
  ) {
    throw new Error('accessSuite: session must be an object')
  }
  validateSessionPolicy(config.session)
}

function validatePermissionsConfig(config: AccessSuiteConfig): void {
  if (
    config.permissions !== undefined &&
    (!config.permissions ||
      typeof config.permissions !== 'object' ||
      Array.isArray(config.permissions))
  ) {
    throw new Error('accessSuite: permissions must be an object')
  }
  if (
    config.permissions &&
    Object.keys(config.permissions).some((key) => !['models', 'extensions', 'matrix'].includes(key))
  ) {
    throw new Error('accessSuite: permissions contains an unsupported option')
  }
  if (
    config.permissions?.models !== undefined &&
    !Array.isArray(config.permissions.models) &&
    typeof config.permissions.models !== 'function'
  ) {
    throw new Error('accessSuite: permissions.models must be an array or a function')
  }
  if (
    config.permissions?.matrix !== undefined &&
    (!config.permissions.matrix ||
      typeof config.permissions.matrix !== 'object' ||
      Array.isArray(config.permissions.matrix))
  ) {
    throw new Error('accessSuite: permissions.matrix must be an object')
  }
  if (
    config.permissions?.matrix &&
    Object.keys(config.permissions.matrix).some(
      (key) => key !== 'categories' && key !== 'resources'
    )
  ) {
    throw new Error('accessSuite: permissions.matrix accepts only categories and resources')
  }
  if (
    config.permissions?.matrix?.categories !== undefined &&
    !Array.isArray(config.permissions.matrix.categories)
  ) {
    throw new Error('accessSuite: permissions.matrix.categories must be an array')
  }
  if (
    config.permissions?.matrix?.resources !== undefined &&
    (!config.permissions.matrix.resources ||
      typeof config.permissions.matrix.resources !== 'object' ||
      Array.isArray(config.permissions.matrix.resources))
  ) {
    throw new Error('accessSuite: permissions.matrix.resources must be an object')
  }
  if (
    config.permissions?.extensions !== undefined &&
    (!Array.isArray(config.permissions.extensions) ||
      config.permissions.extensions.some((fn) => typeof fn !== 'function'))
  ) {
    throw new Error('accessSuite: permissions.extensions must be an array of functions')
  }
}

function validateRateLimitConfig(config: AccessSuiteConfig): void {
  if (
    config.rateLimit !== undefined &&
    (!config.rateLimit || typeof config.rateLimit !== 'object' || Array.isArray(config.rateLimit))
  ) {
    throw new Error('accessSuite: rateLimit must be an object')
  }
  if (
    config.rateLimit &&
    Object.keys(config.rateLimit).some((key) => key !== 'sourceAddress' && key !== 'clientIpHeader')
  ) {
    throw new Error('accessSuite: rateLimit contains an unsupported option')
  }
  if (
    config.rateLimit?.sourceAddress !== undefined &&
    typeof config.rateLimit.sourceAddress !== 'function'
  ) {
    throw new Error('accessSuite: rateLimit.sourceAddress must be a function')
  }
  if (
    config.rateLimit?.clientIpHeader !== undefined &&
    (typeof config.rateLimit.clientIpHeader !== 'string' ||
      config.rateLimit.clientIpHeader.trim() === '')
  ) {
    throw new Error('accessSuite: rateLimit.clientIpHeader must be a non-empty header name')
  }
}

function validateAdminConfig(config: AccessSuiteConfig): void {
  if (
    config.admin !== undefined &&
    (!config.admin || typeof config.admin !== 'object' || Array.isArray(config.admin))
  ) {
    throw new Error('accessSuite: admin must be an object')
  }
  if (
    config.admin &&
    Object.keys(config.admin).some((key) => key !== 'accessHub' && key !== 'footer')
  ) {
    if ('users' in config.admin) {
      throw new Error(
        'accessSuite: admin.users is unsupported; use admin.accessHub to control Access Hub visibility'
      )
    }
    throw new Error('accessSuite: admin contains an unsupported option')
  }
  if (config.admin?.accessHub !== undefined && typeof config.admin.accessHub !== 'boolean') {
    throw new Error('accessSuite: admin.accessHub must be a boolean')
  }
  if (
    config.admin?.footer !== undefined &&
    (!config.admin.footer ||
      typeof config.admin.footer !== 'object' ||
      Array.isArray(config.admin.footer))
  ) {
    throw new Error('accessSuite: admin.footer must be an object')
  }
  if (config.admin?.footer && Object.keys(config.admin.footer).some((key) => key !== 'items')) {
    throw new Error('accessSuite: admin.footer contains an unsupported option')
  }
  if (config.admin?.footer?.items !== undefined && !Array.isArray(config.admin.footer.items)) {
    throw new Error('accessSuite: admin.footer.items must be an array')
  }
}

function validateEmailConfig(config: AccessSuiteConfig): void {
  if (
    config.email !== undefined &&
    (!config.email || typeof config.email !== 'object' || Array.isArray(config.email))
  ) {
    throw new Error('accessSuite: email must be an object')
  }
  if (
    config.email &&
    Object.keys(config.email).some(
      (key) => !['brandName', 'logo', 'locale', 'theme', 'templates', 'enrichData'].includes(key)
    )
  ) {
    throw new Error('accessSuite: email contains an unsupported option')
  }
  if (config.email?.brandName !== undefined && typeof config.email.brandName !== 'string') {
    throw new Error('accessSuite: email.brandName must be a string')
  }
  if (config.email?.theme !== undefined && typeof config.email.theme !== 'function') {
    throw new Error('accessSuite: email.theme must be a function')
  }
  if (
    config.email?.locale !== undefined &&
    (!config.email.locale ||
      typeof config.email.locale !== 'object' ||
      Array.isArray(config.email.locale))
  ) {
    throw new Error('accessSuite: email.locale must be an object')
  }
  if (config.email?.locale?.defaultLocale != null) {
    if (typeof config.email.locale.defaultLocale !== 'string') {
      throw new Error('accessSuite: email.locale.defaultLocale must be a string')
    }
  }
  if (
    config.email?.locale?.resolveLocale !== undefined &&
    typeof config.email.locale.resolveLocale !== 'function'
  ) {
    throw new Error('accessSuite: email.locale.resolveLocale must be a function')
  }
  for (const key of ['templates', 'enrichData'] as const) {
    const registry = config.email?.[key]
    if (
      registry !== undefined &&
      (!registry || typeof registry !== 'object' || Array.isArray(registry))
    ) {
      throw new Error(`accessSuite: email.${key} must be an object`)
    }
    if (registry) {
      const allowed = ['invitation', 'loginOtp', 'resetPassword', 'setPassword']
      for (const [name, callback] of Object.entries(registry)) {
        if (!allowed.includes(name))
          throw new Error(`accessSuite: email.${key}.${name} is unsupported`)
        if (typeof callback !== 'function') {
          throw new Error(`accessSuite: email.${key}.${name} must be a function`)
        }
      }
    }
  }
}

export function validateConfig(config: AccessSuiteConfig): void {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('accessSuite: configuration must be an object')
  }
  const obsolete: Record<string, string> = {
    methods: 'auth',
    modules: 'top-level capability options (invitations and apiTokens)',
    invitationExpiresIn: 'invitations.expiresIn',
    throttling: 'rateLimit',
    register: 'permissions.models',
    models: 'permissions.models',
    registerExtensions: 'permissions.extensions',
    categories: 'permissions.matrix.categories',
    resources: 'permissions.matrix.resources',
    translations: 'PayloadConfig.i18n.translations',
    users: 'PayloadConfig.admin.user and collections',
  }
  for (const [key, replacement] of Object.entries(obsolete)) {
    if (key in config)
      throw new Error(`accessSuite: "${key}" is no longer supported; use ${replacement}`)
  }
  const supported = new Set([
    'secret',
    'auth',
    'session',
    'invitations',
    'apiTokens',
    'permissions',
    'admin',
    'email',
    'rateLimit',
    'onAudit',
  ])
  for (const key of Object.keys(config)) {
    if (!supported.has(key))
      throw new Error(`accessSuite: unsupported configuration option "${key}"`)
  }
  if (
    'secret' in config &&
    (typeof config.secret !== 'string' || config.secret.length < 32 || !/\S/.test(config.secret))
  ) {
    throw new Error('accessSuite: secret must be at least 32 characters and contain non-whitespace')
  }

  validateAuthConfig(config)
  if (config.secret !== undefined) {
    const ba = toBetterAuthHostOptions({ ...config, secret: config.secret })
    assertNoForbiddenHostAuthKeys(ba as Record<string, unknown>)
  }
  if (config.apiTokens !== undefined && typeof config.apiTokens !== 'boolean') {
    throw new Error('accessSuite: apiTokens must be a boolean')
  }
  if (
    config.invitations !== undefined &&
    typeof config.invitations !== 'boolean' &&
    (!config.invitations ||
      typeof config.invitations !== 'object' ||
      Array.isArray(config.invitations))
  ) {
    throw new Error('accessSuite: invitations must be a boolean or an options object')
  }
  if (
    config.invitations &&
    typeof config.invitations === 'object' &&
    Object.keys(config.invitations).some((key) => key !== 'expiresIn')
  ) {
    throw new Error('accessSuite: invitations accepts only expiresIn')
  }
  resolveInvitationExpiresIn(
    typeof config.invitations === 'object' ? config.invitations.expiresIn : undefined
  )
  resolveLoginOtpFromOptions(config)
  validatePermissionsConfig(config)
  validateRateLimitConfig(config)
  validateAdminConfig(config)
  if (config.onAudit !== undefined && typeof config.onAudit !== 'function') {
    throw new Error('accessSuite: onAudit must be a function')
  }
  validateEmailConfig(config)
}

export function validateHostRuntime(config: HostRuntimeDeps): void {
  if (!config.database) throw new Error('database required')
  if (!config.getPayload) throw new Error('getPayload required')
  if (!config.withAdvisoryLocks) throw new Error('withAdvisoryLocks required')
  if (!config.dbNow) throw new Error('dbNow required')
  if (!config.baseURL) throw new Error('baseURL required')
  if (!config.trustedOrigins?.length) throw new Error('trustedOrigins required')
  if (config.trustedOrigins.includes('*')) {
    throw new Error('trustedOrigins must not include *')
  }
  resolveInvitationExpiresIn(config.invitationExpiresIn)
  validateSessionPolicy(config.betterAuthOptions.session)
}
