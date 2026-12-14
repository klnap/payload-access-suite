import { formatExpiresAt } from '../../shared/email/rendering/resolve-email-render-context'
import type {
  EmailKind,
  EmailRenderContext,
  InvitationEmailCopy,
  LoginOtpEmailCopy,
  ResetPasswordEmailCopy,
  SetPasswordEmailCopy,
} from '../../shared/email/types'

const FOOTER_TRANSLATION_KEY: Record<EmailKind, string> = {
  invitation: 'invitationFooter',
  'login-otp': 'loginOtpFooter',
  'reset-password': 'resetPasswordFooter',
  'set-password': 'setPasswordFooter',
}

function footerLine(ctx: EmailRenderContext, kind: EmailKind): string | undefined {
  return ctx.theme.footer?.line ?? ctx.t(`accessSuite:email:${FOOTER_TRANSLATION_KEY[kind]}`)
}

export function buildInvitationEmailCopy(
  ctx: EmailRenderContext,
  expiresAtIso: string
): InvitationEmailCopy {
  const expiresAt = formatExpiresAt(expiresAtIso, ctx.locale)
  return {
    subject: ctx.t('accessSuite:email:invitationSubject', { appName: ctx.appName }),
    preview: ctx.t('accessSuite:email:invitationPreview', { appName: ctx.appName }),
    title: ctx.t('accessSuite:email:invitationTitle'),
    body: ctx.t('accessSuite:email:invitationBody', { appName: ctx.appName }),
    cta: ctx.t('accessSuite:email:invitationCta'),
    expiresLine: ctx.t('accessSuite:email:invitationExpires', { expiresAt }),
    footerLine: footerLine(ctx, 'invitation'),
  }
}

export function buildLoginOtpEmailCopy(
  ctx: EmailRenderContext,
  expiresInMinutes: number
): LoginOtpEmailCopy {
  return {
    subject: ctx.t('accessSuite:email:loginOtpSubject'),
    preview: ctx.t('accessSuite:email:loginOtpPreview', { minutes: expiresInMinutes }),
    title: ctx.t('accessSuite:email:loginOtpTitle'),
    body: ctx.t('accessSuite:email:loginOtpBody'),
    otpLabel: ctx.t('accessSuite:email:loginOtpLabel'),
    otpDivider: ctx.t('accessSuite:email:loginOtpDivider'),
    signInCta: ctx.t('accessSuite:email:loginOtpSignInCta'),
    expiresLine: ctx.t('accessSuite:email:loginOtpExpires', { minutes: expiresInMinutes }),
    footerLine: footerLine(ctx, 'login-otp'),
  }
}

export function buildResetPasswordEmailCopy(
  ctx: EmailRenderContext,
  expiresAtIso: string
): ResetPasswordEmailCopy {
  const expiresAt = formatExpiresAt(expiresAtIso, ctx.locale)
  return {
    subject: ctx.t('accessSuite:email:resetPasswordSubject'),
    preview: ctx.t('accessSuite:email:resetPasswordPreview'),
    title: ctx.t('accessSuite:email:resetPasswordTitle'),
    body: ctx.t('accessSuite:email:resetPasswordBody'),
    cta: ctx.t('accessSuite:email:resetPasswordCta'),
    expiresLine: ctx.t('accessSuite:email:resetPasswordExpires', { expiresAt }),
    footerLine: footerLine(ctx, 'reset-password'),
  }
}

export function buildSetPasswordEmailCopy(
  ctx: EmailRenderContext,
  expiresAtIso: string
): SetPasswordEmailCopy {
  const expiresAt = formatExpiresAt(expiresAtIso, ctx.locale)
  return {
    subject: ctx.t('accessSuite:email:setPasswordSubject'),
    preview: ctx.t('accessSuite:email:setPasswordPreview'),
    title: ctx.t('accessSuite:email:setPasswordTitle'),
    body: ctx.t('accessSuite:email:setPasswordBody', { appName: ctx.appName }),
    cta: ctx.t('accessSuite:email:setPasswordCta'),
    expiresLine: ctx.t('accessSuite:email:setPasswordExpires', { expiresAt }),
    footerLine: footerLine(ctx, 'set-password'),
  }
}
