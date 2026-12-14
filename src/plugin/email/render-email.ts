import { render } from '@react-email/render'
import type { Payload } from 'payload'
import { LoginOtpEmail } from '../../modules/auth/methods/email-and-password/emails/login-otp-email'
import { ResetPasswordEmail } from '../../modules/auth/methods/email-and-password/emails/reset-password-email'
import { SetPasswordEmail } from '../../modules/auth/methods/email-and-password/emails/set-password-email'
import { InvitationEmail } from '../../modules/invitations/emails/invitation-email'
import type {
  EmailKind,
  EmailRenderContext,
  EmailRenderProps,
  EmailTemplateComponent,
  EmailTemplateRegistry,
  InvitationEmailData,
  LoginOtpEmailData,
  ResetPasswordEmailData,
  SetPasswordEmailData,
} from '../../shared/email/types'
import type { AccessSuiteConfig } from '../config/types'
import {
  buildInvitationEmailCopy,
  buildLoginOtpEmailCopy,
  buildResetPasswordEmailCopy,
  buildSetPasswordEmailCopy,
} from './build-email-copy'

function registryKey(kind: EmailKind): keyof EmailTemplateRegistry {
  switch (kind) {
    case 'invitation':
      return 'invitation'
    case 'login-otp':
      return 'loginOtp'
    case 'reset-password':
      return 'resetPassword'
    case 'set-password':
      return 'setPassword'
  }
}

async function resolveExtras<K extends EmailKind>(
  kind: K,
  payload: Payload,
  options: AccessSuiteConfig,
  data: EmailRenderProps<K>['data']
): Promise<Record<string, unknown> | undefined> {
  const enrich = options.email?.enrichData
  if (!enrich) return undefined
  switch (kind) {
    case 'invitation':
      return enrich.invitation?.({ data: data as InvitationEmailData, payload })
    case 'login-otp':
      return enrich.loginOtp?.({ data: data as LoginOtpEmailData, payload })
    case 'reset-password':
      return enrich.resetPassword?.({ data: data as ResetPasswordEmailData, payload })
    case 'set-password':
      return enrich.setPassword?.({ data: data as SetPasswordEmailData, payload })
  }
}

async function renderWithOverride<K extends EmailKind>(
  kind: K,
  _ctx: EmailRenderContext,
  props: EmailRenderProps<K>,
  options: AccessSuiteConfig,
  _payload: Payload
): Promise<{ html: string; subject: string; text: string }> {
  const override = options.email?.templates?.[registryKey(kind)]
  const element = override
    ? (override as EmailTemplateComponent<K>)(props)
    : defaultElement(kind, props)

  const html = await render(element)
  const copy = props.copy as { subject: string }
  const text = plainTextForKind(kind, props)
  return { html, subject: copy.subject, text }
}

function defaultElement<K extends EmailKind>(kind: K, props: EmailRenderProps<K>) {
  switch (kind) {
    case 'invitation':
      return InvitationEmail(props as EmailRenderProps<'invitation'>)
    case 'login-otp':
      return LoginOtpEmail(props as EmailRenderProps<'login-otp'>)
    case 'reset-password':
      return ResetPasswordEmail(props as EmailRenderProps<'reset-password'>)
    case 'set-password':
      return SetPasswordEmail(props as EmailRenderProps<'set-password'>)
  }
}

function plainTextForKind<K extends EmailKind>(kind: K, props: EmailRenderProps<K>): string {
  const { copy, data } = props
  const lines: string[] = [data.appName, '', copy.title, '', copy.body]
  switch (kind) {
    case 'invitation': {
      const d = data as InvitationEmailData
      const c = copy as EmailRenderProps<'invitation'>['copy']
      lines.push('', `${c.cta}: ${d.inviteUrl}`, c.expiresLine)
      break
    }
    case 'login-otp': {
      const d = data as LoginOtpEmailData
      const c = copy as EmailRenderProps<'login-otp'>['copy']
      lines.push('', c.otpLabel, d.otp, '', c.expiresLine)
      break
    }
    case 'reset-password': {
      const d = data as ResetPasswordEmailData
      const c = copy as EmailRenderProps<'reset-password'>['copy']
      lines.push('', `${c.cta}: ${d.resetUrl}`, c.expiresLine)
      break
    }
    case 'set-password': {
      const d = data as SetPasswordEmailData
      const c = copy as EmailRenderProps<'set-password'>['copy']
      lines.push('', `${c.cta}: ${d.setPasswordUrl}`, c.expiresLine)
      break
    }
  }
  if ('footerLine' in copy && copy.footerLine) {
    lines.push('', copy.footerLine)
  }
  return lines.join('\n')
}

export async function renderInvitationEmailWithContext(args: {
  ctx: EmailRenderContext
  payload: Payload
  options: AccessSuiteConfig
  inviteUrl: string
  expiresAt: Date
}): Promise<{ html: string; text: string; subject: string }> {
  const expiresAtIso = args.expiresAt.toISOString()
  const data: InvitationEmailData = {
    inviteUrl: args.inviteUrl,
    expiresAtIso,
    appName: args.ctx.appName,
  }
  const copy = buildInvitationEmailCopy(args.ctx, expiresAtIso)
  const extras = await resolveExtras('invitation', args.payload, args.options, data)
  const props: EmailRenderProps<'invitation'> = {
    data,
    copy,
    brand: args.ctx.brand,
    theme: args.ctx.theme,
    locale: args.ctx.locale,
    extras,
  }
  return renderWithOverride('invitation', args.ctx, props, args.options, args.payload)
}

export async function renderLoginOtpEmailWithContext(args: {
  ctx: EmailRenderContext
  payload: Payload
  options: AccessSuiteConfig
  otp: string
  expiresInMinutes: number
}): Promise<{ html: string; text: string; subject: string }> {
  const data: LoginOtpEmailData = {
    otp: args.otp,
    expiresInMinutes: args.expiresInMinutes,
    appName: args.ctx.appName,
  }
  const copy = buildLoginOtpEmailCopy(args.ctx, args.expiresInMinutes)
  const extras = await resolveExtras('login-otp', args.payload, args.options, data)
  const props: EmailRenderProps<'login-otp'> = {
    data,
    copy,
    brand: args.ctx.brand,
    theme: args.ctx.theme,
    locale: args.ctx.locale,
    extras,
  }
  return renderWithOverride('login-otp', args.ctx, props, args.options, args.payload)
}

export async function renderResetPasswordEmailWithContext(args: {
  ctx: EmailRenderContext
  payload: Payload
  options: AccessSuiteConfig
  resetUrl: string
  expiresAt: Date
}): Promise<{ html: string; text: string; subject: string }> {
  const expiresAtIso = args.expiresAt.toISOString()
  const data: ResetPasswordEmailData = {
    resetUrl: args.resetUrl,
    expiresAtIso,
    appName: args.ctx.appName,
  }
  const copy = buildResetPasswordEmailCopy(args.ctx, expiresAtIso)
  const extras = await resolveExtras('reset-password', args.payload, args.options, data)
  const props: EmailRenderProps<'reset-password'> = {
    data,
    copy,
    brand: args.ctx.brand,
    theme: args.ctx.theme,
    locale: args.ctx.locale,
    extras,
  }
  return renderWithOverride('reset-password', args.ctx, props, args.options, args.payload)
}

export async function renderSetPasswordEmailWithContext(args: {
  ctx: EmailRenderContext
  payload: Payload
  options: AccessSuiteConfig
  setPasswordUrl: string
  expiresAt: Date
}): Promise<{ html: string; text: string; subject: string }> {
  const expiresAtIso = args.expiresAt.toISOString()
  const data: SetPasswordEmailData = {
    setPasswordUrl: args.setPasswordUrl,
    expiresAtIso,
    appName: args.ctx.appName,
  }
  const copy = buildSetPasswordEmailCopy(args.ctx, expiresAtIso)
  const extras = await resolveExtras('set-password', args.payload, args.options, data)
  const props: EmailRenderProps<'set-password'> = {
    data,
    copy,
    brand: args.ctx.brand,
    theme: args.ctx.theme,
    locale: args.ctx.locale,
    extras,
  }
  return renderWithOverride('set-password', args.ctx, props, args.options, args.payload)
}
