import type { Payload } from 'payload'
import type { ReactElement } from 'react'
import type { EmailTranslationKey } from '../i18n/t-access-suite'

export type EmailKind = 'invitation' | 'login-otp' | 'reset-password' | 'set-password'

export type EmailSendKind = 'invite' | 'otp' | 'reset' | 'set-password'

export type EmailBrand =
  | {
      kind: 'image'
      /** Wordmark on light backgrounds (matches admin light theme). */
      src: string
      /** Wordmark on dark backgrounds / dark inbox (matches admin dark theme). */
      srcDark?: string
      alt?: string
      width?: number
      height?: number
    }
  | { kind: 'none' }

/** Wordmark paths under `serverURL` (or absolute URLs). Resolved at send time. */
export type EmailLogo = {
  src: string
  srcDark?: string
  alt?: string
  width?: number
  height?: number
}

/** Payload-locale selection for transactional messages, including background sends. */
export type EmailLocaleOptions = {
  defaultLocale?: string
  resolveLocale?: (args: {
    payload: Payload
    to: string
    userId?: string
    kind: EmailSendKind
  }) => Promise<string> | string
}

/** Supported email theme color overrides. */
export type EmailThemeColors = {
  primary?: string
  muted?: string
  background?: string
  surface?: string
  primaryActionColor?: string
}

/** Optional footer copy and link shared by the rendered Access Suite email templates. */
export type EmailThemeFooter = {
  line?: string
  linkUrl?: string
  linkLabel?: string
}

export type EmailThemeResolved = {
  colors: {
    /** Primary text (`--theme-text` / elevation-900) */
    primary: string
    /** Secondary text (elevation-500) */
    muted: string
    /** Page background (elevation-50) */
    background: string
    /** Card surface (elevation-0) */
    surface: string
    /** Dividers / card border (elevation-150) */
    border: string
    /** Band sections e.g. header/footer (elevation-50) */
    sectionBackground: string
    /** Outline / secondary control border (elevation-250) */
    buttonBorder: string
    /** Primary button fill (`btn--style-primary`) */
    buttonPrimaryBackground: string
    buttonPrimaryForeground: string
    containerMaxWidth: number
  }
  footer?: EmailThemeFooter
}

/** Resolve the Access Suite email theme using the host Payload instance and selected locale. */
export type EmailThemeProvider = (args: {
  payload: Payload
  serverURL: string
  locale: string
  appName: string
}) =>
  | Promise<Partial<EmailThemeColors> & { footer?: EmailThemeFooter }>
  | (Partial<EmailThemeColors> & { footer?: EmailThemeFooter })

export type InvitationEmailData = {
  inviteUrl: string
  expiresAtIso: string
  appName: string
}

export type LoginOtpEmailData = {
  otp: string
  expiresInMinutes: number
  appName: string
}

export type ResetPasswordEmailData = {
  resetUrl: string
  expiresAtIso: string
  appName: string
}

export type SetPasswordEmailData = {
  setPasswordUrl: string
  expiresAtIso: string
  appName: string
}

export type EmailDataByKind = {
  invitation: InvitationEmailData
  'login-otp': LoginOtpEmailData
  'reset-password': ResetPasswordEmailData
  'set-password': SetPasswordEmailData
}

export type InvitationEmailCopy = {
  subject: string
  preview: string
  title: string
  body: string
  cta: string
  expiresLine: string
  footerLine?: string
}

export type LoginOtpEmailCopy = {
  subject: string
  preview: string
  title: string
  body: string
  otpLabel: string
  otpDivider: string
  signInCta: string
  expiresLine: string
  footerLine?: string
}

export type ResetPasswordEmailCopy = {
  subject: string
  preview: string
  title: string
  body: string
  cta: string
  expiresLine: string
  footerLine?: string
}

export type SetPasswordEmailCopy = {
  subject: string
  preview: string
  title: string
  body: string
  cta: string
  expiresLine: string
  footerLine?: string
}

export type EmailCopyByKind = {
  invitation: InvitationEmailCopy
  'login-otp': LoginOtpEmailCopy
  'reset-password': ResetPasswordEmailCopy
  'set-password': SetPasswordEmailCopy
}

export type EmailRenderProps<K extends EmailKind> = {
  data: EmailDataByKind[K]
  copy: EmailCopyByKind[K]
  brand: EmailBrand
  theme: EmailThemeResolved
  locale?: string
  themeMode?: 'auto' | 'light' | 'dark'
  extras?: Record<string, unknown>
}

export type EmailTemplateComponent<K extends EmailKind> = (
  props: EmailRenderProps<K>
) => ReactElement

export type EmailTemplateRegistry = {
  invitation?: EmailTemplateComponent<'invitation'>
  loginOtp?: EmailTemplateComponent<'login-otp'>
  resetPassword?: EmailTemplateComponent<'reset-password'>
  setPassword?: EmailTemplateComponent<'set-password'>
}

/** Optional per-message data enrichers for custom email templates. */
export type EmailEnrichData = {
  invitation?: (args: {
    data: InvitationEmailData
    payload: Payload
  }) => Promise<Record<string, unknown>> | Record<string, unknown>
  loginOtp?: (args: {
    data: LoginOtpEmailData
    payload: Payload
  }) => Promise<Record<string, unknown>> | Record<string, unknown>
  resetPassword?: (args: {
    data: ResetPasswordEmailData
    payload: Payload
  }) => Promise<Record<string, unknown>> | Record<string, unknown>
  setPassword?: (args: {
    data: SetPasswordEmailData
    payload: Payload
  }) => Promise<Record<string, unknown>> | Record<string, unknown>
}

export type EmailOptions = {
  /** Overrides the Payload admin title used as the email wordmark. */
  brandName?: string
  /** Wordmark shown in email headers. */
  logo?: EmailLogo
  /** Locale selection for each transactional message. */
  locale?: EmailLocaleOptions
  /** Resolve colors and footer content for each email. */
  theme?: EmailThemeProvider
  /** Replace one or more built-in templates with typed React Email components. */
  templates?: Partial<EmailTemplateRegistry>
  /** Add consumer data to supported message templates. */
  enrichData?: Partial<EmailEnrichData>
}

export type EmailRenderContext = {
  serverURL: string
  /** Payload `config.routes.admin` (default `/admin`). */
  adminRoute: string
  appName: string
  locale: string
  from: { address?: string; name?: string }
  brand: EmailBrand
  theme: EmailThemeResolved
  adapterName?: string
  t: (key: EmailTranslationKey, vars?: Record<string, string | number>) => string
}
