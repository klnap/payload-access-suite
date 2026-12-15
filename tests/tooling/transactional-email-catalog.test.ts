import { describe, expect, test } from 'bun:test'
import { render } from '@react-email/render'
import { createElement } from 'react'
import {
  previewInvitationProps,
  previewLoginOtpProps,
  previewResetPasswordProps,
  previewSetPasswordProps,
  previewTheme,
} from '../../src/exports/email/preview-mocks'
import InvitationEmailPreview from '../../src/exports/email/templates/invitation-email'
// Preview entry shims (`src/emails/**`) — *Preview bindings attach PreviewProps for email:dev.
import LoginOtpEmailPreview from '../../src/exports/email/templates/login-otp-email'
import ResetPasswordEmailPreview from '../../src/exports/email/templates/reset-password-email'
import SetPasswordEmailPreview from '../../src/exports/email/templates/set-password-email'
// Product implementation (`modules/auth/emails/**`) — used for render/HTML assertions.
import { LoginOtpEmail } from '../../src/modules/auth/methods/email-and-password/emails/login-otp-email'
import type { AccessSuiteConfig } from '../../src/plugin/config/types'
import {
  buildInvitationEmailCopy,
  buildLoginOtpEmailCopy,
  buildResetPasswordEmailCopy,
  buildSetPasswordEmailCopy,
} from '../../src/plugin/email/build-email-copy'
import {
  renderInvitationEmailWithContext,
  renderLoginOtpEmailWithContext,
  renderResetPasswordEmailWithContext,
  renderSetPasswordEmailWithContext,
} from '../../src/plugin/email/render-email'
import {
  renderInvitationEmail,
  renderLoginOtpEmail,
  renderResetPasswordEmail,
  renderSetPasswordEmail,
} from '../../src/plugin/email/render-transactional-emails'
import {
  formatExpiresAt,
  resolveEmailRenderContext,
} from '../../src/shared/email/rendering/resolve-email-render-context'
import type { EmailSendKind } from '../../src/shared/email/types'
import { emailTranslationsEn } from '../../src/shared/i18n/email-translations'

const SEND_KINDS: EmailSendKind[] = ['invite', 'otp', 'reset', 'set-password']

function mockPayload(): import('payload').Payload {
  return {
    config: {
      serverURL: 'https://cms.example.test',
      routes: { admin: '/admin' },
      admin: { meta: { title: 'Test CMS' } },
      localization: { defaultLocale: 'en', locales: ['en'] },
    },
    secret: 'x'.repeat(32),
  } as import('payload').Payload
}

const options: AccessSuiteConfig = { secret: 'x'.repeat(32) }

describe('transactional email catalog', () => {
  test('ships English email copy only', () => {
    expect(emailTranslationsEn.invitationTitle).toBe('Activate your account')
  })

  test('React Email preview entrypoints expose PreviewProps', () => {
    expect(InvitationEmailPreview.PreviewProps).toBe(previewInvitationProps)
    expect(LoginOtpEmailPreview.PreviewProps).toBe(previewLoginOtpProps)
    expect(ResetPasswordEmailPreview.PreviewProps).toBe(previewResetPasswordProps)
    expect(SetPasswordEmailPreview.PreviewProps).toBe(previewSetPasswordProps)
  })

  test('resolveEmailRenderContext for each send kind', async () => {
    const payload = mockPayload()
    for (const sendKind of SEND_KINDS) {
      const ctx = await resolveEmailRenderContext({
        payload,
        options,
        to: 'user@example.com',
        sendKind,
        appName: 'Test CMS',
      })
      expect(ctx.locale).toBe('en')
      expect(ctx.t('accessSuite:email:invitationFooter').length).toBeGreaterThan(0)
    }
  })

  test('copy builders produce subject and preview for all kinds', async () => {
    const payload = mockPayload()
    const ctx = await resolveEmailRenderContext({
      payload,
      options,
      to: 'a@b.c',
      sendKind: 'invite',
      appName: 'Test CMS',
    })
    const expiresIso = '2030-01-15T12:00:00.000Z'

    const cases = [
      buildInvitationEmailCopy(ctx, expiresIso),
      buildLoginOtpEmailCopy(ctx, 10),
      buildResetPasswordEmailCopy(ctx, expiresIso),
      buildSetPasswordEmailCopy(ctx, expiresIso),
    ]

    for (const copy of cases) {
      expect(copy.subject.length).toBeGreaterThan(0)
      expect(copy.preview.length).toBeGreaterThan(0)
      expect(copy.title.length).toBeGreaterThan(0)
      expect(copy.body.length).toBeGreaterThan(0)
      expect(copy.expiresLine.length).toBeGreaterThan(0)
    }
    expect(cases[0]?.expiresLine).toContain(formatExpiresAt(expiresIso, ctx.locale))
  })

  test('renderWithContext returns html, text, and subject for all kinds', async () => {
    const payload = mockPayload()
    const expiresAt = new Date('2030-01-15T12:00:00.000Z')

    const inviteCtx = await resolveEmailRenderContext({
      payload,
      options,
      to: 'a@b.c',
      sendKind: 'invite',
      appName: 'Test CMS',
    })
    const invite = await renderInvitationEmailWithContext({
      ctx: inviteCtx,
      payload,
      options,
      inviteUrl: 'https://cms.example.test/invite',
      expiresAt,
    })
    expect(invite.subject).toBe(
      emailTranslationsEn.invitationSubject.replace('{{appName}}', 'Test CMS')
    )
    expect(invite.html).toContain('https://cms.example.test/invite')
    expect(invite.text).toContain('https://cms.example.test/invite')
    expect(invite.text).toContain('Accept this invitation to join Test CMS.')
    expect(invite.text).not.toContain('set your password')
    expect(invite.text).toContain('Accept this invitation to join Test CMS.')
    expect(invite.text).not.toContain('invited to join')

    const otpCtx = await resolveEmailRenderContext({
      payload,
      options,
      to: 'a@b.c',
      sendKind: 'otp',
      appName: 'Test CMS',
    })
    const otp = await renderLoginOtpEmailWithContext({
      ctx: otpCtx,
      payload,
      options,
      otp: '112233',
      expiresInMinutes: 5,
    })
    expect(otp.subject).toBe(emailTranslationsEn.loginOtpSubject)
    expect(otp.html).toContain('112233')
    expect(otp.text).toContain('112233')

    const resetCtx = await resolveEmailRenderContext({
      payload,
      options,
      to: 'a@b.c',
      sendKind: 'reset',
      appName: 'Test CMS',
    })
    const reset = await renderResetPasswordEmailWithContext({
      ctx: resetCtx,
      payload,
      options,
      resetUrl: 'https://cms.example.test/reset?token=abc',
      expiresAt,
    })
    expect(reset.subject).toBe(emailTranslationsEn.resetPasswordSubject)
    expect(reset.html).toContain('https://cms.example.test/reset?token=abc')
    expect(reset.text).toContain('https://cms.example.test/reset?token=abc')

    const setCtx = await resolveEmailRenderContext({
      payload,
      options,
      to: 'a@b.c',
      sendKind: 'set-password',
      appName: 'Test CMS',
    })
    const setPw = await renderSetPasswordEmailWithContext({
      ctx: setCtx,
      payload,
      options,
      setPasswordUrl: 'https://cms.example.test/set-password?token=xyz',
      expiresAt,
    })
    for (const message of [invite, otp, reset, setPw]) {
      expect(message.html).toMatch(/<h1[^>]*font-weight:500/)
      expect(message.html).not.toMatch(/font-weight:(?:600|700|bold)/)
      expect(message.text.trim().length).toBeGreaterThan(0)
    }
    expect(setPw.subject).toBe(emailTranslationsEn.setPasswordSubject)
    expect(setPw.html).toContain('https://cms.example.test/set-password?token=xyz')
    expect(setPw.text).toContain('https://cms.example.test/set-password?token=xyz')
  })

  test('final HTML includes layout, Email slots, theme, and themed logo', async () => {
    const html = await render(
      createElement(LoginOtpEmail, {
        ...previewLoginOtpProps,
        brand: {
          kind: 'image',
          src: 'https://cdn.example.test/logo.svg',
          srcDark: 'https://cdn.example.test/logo-dark.svg',
          width: 240,
          height: 48,
        },
      })
    )
    const copy = previewLoginOtpProps.copy

    expect(html).toContain(copy.title)
    expect(html).toContain(copy.body)
    expect(html).toContain(copy.expiresLine)
    expect(html.replace(/&#x27;/g, "'")).toContain(copy.footerLine)
    expect(html).toContain(previewLoginOtpProps.data.otp)
    expect(html).toContain('<h1')
    expect(html).toContain('text-align:center')
    expect(html).toContain('max-width:600px')
    expect(html).toContain('border-radius:6px')
    expect(html).toContain('border-radius:4px')
    expect(html).toContain('font-size:30px')
    expect(html).toContain('padding:15px 12px')
    expect(html).not.toContain('box-shadow')
    expect(html).not.toContain('border-radius:16px')
    expect(html).toContain(previewTheme.colors.background)
    expect(html).toContain(previewTheme.colors.surface)
    expect(html).toContain('https://cdn.example.test/logo.svg')
    expect(html).toContain('https://cdn.example.test/logo-dark.svg')
    expect(html).toContain('access-email-logo-light')
    expect(html).toContain('access-email-logo-dark')
    expect(html).toContain('.access-email-body > table > tbody > tr > td')
    expect(html).toContain('[data-applied-color-inversion] .access-email-logo-light')
    expect(html).toContain('[data-applied-color-inversion] .access-email-primary-button')
  })

  test('final HTML omits logo when brand kind is none', async () => {
    const html = await render(
      createElement(LoginOtpEmail, {
        ...previewLoginOtpProps,
        brand: { kind: 'none' },
      })
    )
    expect(html).not.toContain('<img')
    expect(html).toContain(previewLoginOtpProps.copy.title)
    expect(html).not.toContain(previewLoginOtpProps.data.appName)
  })

  test('render-transactional-emails entrypoints for host delivery', async () => {
    const payload = mockPayload()
    const expiresAt = new Date('2030-01-15T12:00:00.000Z')
    const base = {
      payload,
      options,
      to: 'user@example.com',
      appName: 'Test CMS',
    }

    const [invite, otp, reset, setPw] = await Promise.all([
      renderInvitationEmail({
        ...base,
        inviteUrl: 'https://cms.example.test/invite',
        expiresAt,
      }),
      renderLoginOtpEmail({
        ...base,
        otp: '445566',
        expiresInMinutes: 8,
      }),
      renderResetPasswordEmail({
        ...base,
        resetUrl: 'https://cms.example.test/reset#t=1',
        expiresAt,
      }),
      renderSetPasswordEmail({
        ...base,
        setPasswordUrl: 'https://cms.example.test/set-password#t=2',
        expiresAt,
      }),
    ])

    expect(invite.subject).toBe(
      emailTranslationsEn.invitationSubject.replace('{{appName}}', 'Test CMS')
    )
    expect(otp.subject).toBe(emailTranslationsEn.loginOtpSubject)
    expect(reset.subject).toBe(emailTranslationsEn.resetPasswordSubject)
    for (const message of [invite, otp, reset, setPw]) {
      expect(message.html).toMatch(/<h1[^>]*font-weight:500/)
      expect(message.html).not.toMatch(/font-weight:(?:600|700|bold)/)
      expect(message.text.trim().length).toBeGreaterThan(0)
    }
    expect(setPw.subject).toBe(emailTranslationsEn.setPasswordSubject)
    for (const mail of [invite, otp, reset, setPw]) {
      expect(mail.html.length).toBeGreaterThan(100)
      expect(mail.text.length).toBeGreaterThan(20)
    }
  })
})
