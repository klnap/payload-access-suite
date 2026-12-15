import type { Payload } from 'payload'
import { emailTranslationsEn } from '../../i18n/email-translations'
import type { EmailTranslationKey } from '../../i18n/t-access-suite'
import { absolutizePublicUrl, readPayloadAdminRoute } from '../../paths/admin-absolute-url'
import { emailDesign } from '../theme/email-design-tokens'
import { payloadEmailLogo } from '../theme/payload-email-logo'
import type {
  EmailBrand,
  EmailLogo,
  EmailOptions,
  EmailRenderContext,
  EmailSendKind,
  EmailThemeResolved,
} from '../types'

const DEFAULT_THEME: EmailThemeResolved = {
  colors: {
    primary: emailDesign.colors.primary,
    muted: emailDesign.colors.muted,
    background: emailDesign.colors.background,
    surface: emailDesign.colors.surface,
    border: '#E5E5E5',
    sectionBackground: emailDesign.colors.otpBackground,
    buttonBorder: '#E5E5E5',
    buttonPrimaryBackground: emailDesign.colors.primary,
    buttonPrimaryForeground: '#FFFFFF',
    containerMaxWidth: emailDesign.layout.containerWidth,
  },
}

function readPayloadDefaultLocale(payload: Payload): string | undefined {
  const loc = payload.config.localization
  if (!loc) return undefined
  return loc.defaultLocale
}

function resolveDefaultLocale(_payload: Payload, options: EmailOptions): string {
  const fromOptions = options.locale?.defaultLocale
  if (fromOptions) return fromOptions
  return 'en'
}

async function resolveLocale(args: {
  payload: Payload
  options: EmailOptions
  to: string
  userId?: string
  sendKind: EmailSendKind
}): Promise<string> {
  const resolver = args.options.locale?.resolveLocale
  if (resolver) {
    return resolver({
      payload: args.payload,
      to: args.to,
      userId: args.userId,
      kind: args.sendKind,
    })
  }
  return resolveDefaultLocale(args.payload, args.options)
}

function logoToBrand(serverURL: string, logo: EmailLogo): EmailBrand {
  return {
    kind: 'image',
    src: absolutizePublicUrl(serverURL, logo.src),
    srcDark: logo.srcDark ? absolutizePublicUrl(serverURL, logo.srcDark) : undefined,
    alt: logo.alt,
    width: logo.width,
    height: logo.height,
  }
}

async function resolveBrand(args: {
  options: EmailOptions
  serverURL: string
}): Promise<EmailBrand> {
  const logo = args.options.logo
  if (!logo) return { ...payloadEmailLogo }
  return logoToBrand(args.serverURL, logo)
}

async function resolveTheme(args: {
  payload: Payload
  options: EmailOptions
  serverURL: string
  locale: string
  appName: string
}): Promise<EmailThemeResolved> {
  const provider = args.options.theme
  if (!provider) return DEFAULT_THEME
  const partial = await provider({
    payload: args.payload,
    serverURL: args.serverURL,
    locale: args.locale,
    appName: args.appName,
  })
  return {
    colors: {
      primary: partial.primary ?? DEFAULT_THEME.colors.primary,
      muted: partial.muted ?? DEFAULT_THEME.colors.muted,
      background: partial.background ?? DEFAULT_THEME.colors.background,
      surface: partial.surface ?? DEFAULT_THEME.colors.surface,
      border: DEFAULT_THEME.colors.border,
      sectionBackground: DEFAULT_THEME.colors.sectionBackground,
      buttonBorder: DEFAULT_THEME.colors.buttonBorder,
      buttonPrimaryBackground:
        partial.primaryActionColor ?? DEFAULT_THEME.colors.buttonPrimaryBackground,
      buttonPrimaryForeground: DEFAULT_THEME.colors.buttonPrimaryForeground,
      containerMaxWidth: DEFAULT_THEME.colors.containerMaxWidth,
    },
    footer: partial.footer,
  }
}

function readFallbackLanguage(payload: Payload, locale: string): string {
  return (
    payload.config.i18n?.fallbackLanguage ?? readPayloadDefaultLocale(payload) ?? locale ?? 'en'
  )
}

function interpolateTemplate(template: string, vars?: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    vars?.[name] != null ? String(vars[name]) : `{{${name}}}`
  )
}

function readHostEmailBucket(payload: Payload, lang: string): Record<string, string> | undefined {
  const translations = payload.config.i18n?.translations as Record<string, unknown> | undefined
  const language = translations?.[lang]
  if (!language || typeof language !== 'object') return undefined
  const accessSuite = Reflect.get(language, 'accessSuite')
  if (!accessSuite || typeof accessSuite !== 'object') return undefined
  const email = Reflect.get(accessSuite, 'email')
  if (!email || typeof email !== 'object') return undefined
  return Object.fromEntries(
    Object.entries(email).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  )
}

function createEmailTranslator(payload: Payload, locale: string): EmailRenderContext['t'] {
  const fallback = readFallbackLanguage(payload, locale)

  return (key: EmailTranslationKey, vars?: Record<string, string | number>) => {
    const suffix = key.replace('accessSuite:email:', '')
    for (const lang of [locale, fallback, 'en']) {
      const hostRaw = readHostEmailBucket(payload, lang)?.[suffix]
      if (typeof hostRaw === 'string') return interpolateTemplate(hostRaw, vars)
    }
    const bundled = emailTranslationsEn[suffix as keyof typeof emailTranslationsEn]
    if (typeof bundled === 'string') return interpolateTemplate(bundled, vars)
    return key
  }
}

function readEmailFrom(payload: Payload) {
  const email = (
    payload as Payload & { email?: { defaultFromAddress?: string; defaultFromName?: string } }
  ).email
  return {
    address: email?.defaultFromAddress,
    name: email?.defaultFromName,
  }
}

export async function resolveEmailRenderContext(args: {
  payload: Payload
  options: EmailOptions
  to: string
  userId?: string
  sendKind: EmailSendKind
  appName: string
}): Promise<EmailRenderContext> {
  const { payload, options, to, userId, sendKind } = args
  const appName = options.brandName?.trim() || args.appName
  const serverURL = payload.config.serverURL ?? ''
  const adminRoute = readPayloadAdminRoute(payload.config.routes?.admin)
  const locale = await resolveLocale({ payload, options, to, userId, sendKind })
  const t = createEmailTranslator(payload, locale)

  const [brand, theme] = await Promise.all([
    resolveBrand({ options, serverURL }),
    resolveTheme({ payload, options, serverURL, locale, appName }),
  ])

  return {
    serverURL,
    adminRoute,
    appName,
    locale,
    from: readEmailFrom(payload),
    brand,
    theme,
    adapterName: payload.email?.name,
    t,
  }
}

export function formatExpiresAt(iso: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'UTC',
      timeZoneName: 'short',
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

export { DEFAULT_THEME as defaultEmailTheme }
