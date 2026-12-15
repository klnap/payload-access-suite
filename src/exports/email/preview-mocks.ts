import { LOGIN_OTP_EXPIRES_MINUTES } from '../../modules/auth/methods/email-and-password/config/login-otp.config'
import {
  buildInvitationEmailCopy,
  buildLoginOtpEmailCopy,
  buildResetPasswordEmailCopy,
  buildSetPasswordEmailCopy,
} from '../../plugin/email/build-email-copy'
import { defaultEmailTheme } from '../../shared/email/rendering/resolve-email-render-context'
import { payloadEmailLogo } from '../../shared/email/theme/payload-email-logo'
import type { EmailBrand, EmailRenderContext } from '../../shared/email/types'
import { emailTranslationsEn } from '../../shared/i18n/email-translations'
import type { EmailTranslationKey } from '../../shared/i18n/t-access-suite'
import { adminAbsoluteUrl, readPayloadAdminRoute } from '../../shared/paths/admin-absolute-url'

/** Override for `email:dev` when host CMS uses a non-default `routes.admin` (e.g. `/`). */
const previewAdminRoute = readPayloadAdminRoute(
  typeof process !== 'undefined' ? process.env.PAS_EMAIL_PREVIEW_ADMIN_ROUTE : undefined
)

const previewServerURL = 'http://localhost:4000'

const mockBrand: EmailBrand = { ...payloadEmailLogo }

function mockContext(): EmailRenderContext {
  const tree = emailTranslationsEn
  const t = (key: EmailTranslationKey, vars?: Record<string, string | number>) => {
    const suffix = key.replace('accessSuite:email:', '')
    const raw = tree[suffix as keyof typeof tree]
    if (typeof raw !== 'string') return key
    return raw.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
      vars?.[name] != null ? String(vars[name]) : `{{${name}}}`
    )
  }
  return {
    serverURL: previewServerURL,
    adminRoute: previewAdminRoute,
    appName: 'Example CMS',
    locale: 'en',
    from: {},
    brand: mockBrand,
    theme: defaultEmailTheme,
    t,
  }
}

const previewCtx = mockContext()

export const previewInvitationCopy = buildInvitationEmailCopy(
  previewCtx,
  '2026-12-31T23:59:59.000Z'
)

export const previewLoginOtpCopy = buildLoginOtpEmailCopy(previewCtx, LOGIN_OTP_EXPIRES_MINUTES)

export const previewResetPasswordCopy = buildResetPasswordEmailCopy(
  previewCtx,
  '2026-12-31T23:59:59.000Z'
)

export const previewSetPasswordCopy = buildSetPasswordEmailCopy(
  previewCtx,
  '2026-12-31T23:59:59.000Z'
)

export const previewBrand = mockBrand
export const previewTheme = defaultEmailTheme

export const previewInvitationProps = {
  data: {
    inviteUrl: `${adminAbsoluteUrl(previewServerURL, previewAdminRoute, '/invite/accept')}?token=preview`,
    expiresAtIso: '2026-12-31T23:59:59.000Z',
    appName: previewCtx.appName,
  },
  copy: previewInvitationCopy,
  brand: previewBrand,
  theme: previewTheme,
  themeMode: 'light',
} as const

export const previewLoginOtpProps = {
  data: {
    otp: '847291',
    expiresInMinutes: LOGIN_OTP_EXPIRES_MINUTES,
    appName: previewCtx.appName,
  },
  copy: previewLoginOtpCopy,
  brand: previewBrand,
  theme: previewTheme,
  themeMode: 'light',
} as const

export const previewResetPasswordProps = {
  data: {
    resetUrl: `${adminAbsoluteUrl(previewServerURL, previewAdminRoute, '/reset-password')}?token=preview`,
    expiresAtIso: '2026-12-31T23:59:59.000Z',
    appName: previewCtx.appName,
  },
  copy: previewResetPasswordCopy,
  brand: previewBrand,
  theme: previewTheme,
  themeMode: 'light',
} as const

export const previewSetPasswordProps = {
  data: {
    setPasswordUrl: `${adminAbsoluteUrl(previewServerURL, previewAdminRoute, '/set-password')}?token=preview`,
    expiresAtIso: '2026-12-31T23:59:59.000Z',
    appName: previewCtx.appName,
  },
  copy: previewSetPasswordCopy,
  brand: previewBrand,
  theme: previewTheme,
  themeMode: 'light',
} as const
