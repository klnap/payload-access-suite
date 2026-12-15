import { describe, expect, test } from 'bun:test'
import { createElement } from 'react'
import type { AccessSuiteConfig } from '../../src/plugin/config/types'
import {
  buildInvitationEmailCopy,
  buildLoginOtpEmailCopy,
} from '../../src/plugin/email/build-email-copy'
import {
  renderInvitationEmailWithContext,
  renderLoginOtpEmailWithContext,
  renderResetPasswordEmailWithContext,
} from '../../src/plugin/email/render-email'
import {
  formatExpiresAt,
  resolveEmailRenderContext,
} from '../../src/shared/email/rendering/resolve-email-render-context'
import { emailTranslationsEn } from '../../src/shared/i18n/email-translations'

function mockPayload(overrides?: {
  defaultLocale?: string
  serverURL?: string
  adminRoute?: string
  title?: string
}): import('payload').Payload {
  const defaultLocale = overrides?.defaultLocale ?? 'en'
  return {
    config: {
      serverURL: overrides?.serverURL ?? 'https://cms.example.test',
      routes: { admin: overrides?.adminRoute ?? '/admin' },
      admin: { meta: { title: overrides?.title ?? 'Test CMS' } },
      localization: { defaultLocale, locales: ['en', 'fr'] },
    },
    secret: 'x'.repeat(32),
  } as import('payload').Payload
}

describe('resolveEmailRenderContext', () => {
  test('uses email.locale.defaultLocale and logo paths', async () => {
    const payload = mockPayload({ defaultLocale: 'en' })
    const options: AccessSuiteConfig = {
      secret: 'x'.repeat(32),
      email: {
        locale: { defaultLocale: 'fr' },
        logo: {
          src: '/brand/logo.png',
          alt: 'Logo',
        },
      },
    }

    const ctx = await resolveEmailRenderContext({
      payload,
      options: options.email ?? {},
      to: 'user@example.com',
      sendKind: 'invite',
      appName: 'Test CMS',
    })

    expect(ctx.locale).toBe('fr')
    expect(ctx.adminRoute).toBe('/admin')
    expect(ctx.brand).toEqual({
      kind: 'image',
      src: 'https://cms.example.test/brand/logo.png',
      alt: 'Logo',
    })
    expect(ctx.t('accessSuite:email:invitationTitle')).toBe(emailTranslationsEn.invitationTitle)
  })

  test('resolves text branding, custom action color, and neutral defaults', async () => {
    const ctx = await resolveEmailRenderContext({
      payload: mockPayload({ defaultLocale: 'en' }),
      options: {
        brandName: 'Northstar',
        theme: () => ({ primaryActionColor: '#3156D8' }),
      },
      to: 'user@example.com',
      sendKind: 'invite',
      appName: 'Test CMS',
    })

    expect(ctx.appName).toBe('Northstar')
    expect(ctx.brand).toMatchObject({ kind: 'image', alt: 'Payload' })
    expect(ctx.theme.colors.background).toBe('#F5F5F5')
    expect(ctx.theme.colors.surface).toBe('#FFFFFF')
    expect(ctx.theme.colors.border).toBe('#E5E5E5')
    expect(ctx.theme.colors.buttonPrimaryBackground).toBe('#3156D8')
    expect(ctx.theme.colors.containerMaxWidth).toBe(600)
  })

  test('uses host email translations and falls back to English for another locale', async () => {
    const payload = mockPayload()
    Object.assign(payload.config, {
      i18n: {
        fallbackLanguage: 'fr',
        translations: { fr: { accessSuite: { email: { invitationTitle: 'Host invitation' } } } },
      },
    })
    const ctx = await resolveEmailRenderContext({
      payload,
      options: { locale: { defaultLocale: 'fr' } },
      to: 'user@example.com',
      sendKind: 'invite',
      appName: 'Test CMS',
    })
    expect(ctx.t('accessSuite:email:invitationTitle')).toBe('Host invitation')
    expect(ctx.t('accessSuite:email:invitationSubject')).toBe(emailTranslationsEn.invitationSubject)
  })
})

describe('buildInvitationEmailCopy', () => {
  test('interpolates expiry in expires line', async () => {
    const payload = mockPayload()
    const options: AccessSuiteConfig = {
      secret: 'x'.repeat(32),
      email: { locale: { defaultLocale: 'en' } },
    }
    const ctx = await resolveEmailRenderContext({
      payload,
      options: options.email ?? {},
      to: 'a@b.c',
      sendKind: 'invite',
      appName: 'Test CMS',
    })
    const copy = buildInvitationEmailCopy(ctx, '2030-01-15T12:00:00.000Z')
    expect(copy.subject).toBe("You're invited to Test CMS")
    expect(copy.preview).toBe('Accept your invitation')
    expect(copy.body).toBe('Accept this invitation to join Test CMS.')
    expect(copy.cta).toBe(emailTranslationsEn.invitationCta)
    expect(copy.expiresLine).toContain('2030')
  })

  test('expires line uses long full date', () => {
    const formatted = formatExpiresAt('2030-06-15T14:30:00.000Z', 'en')
    expect(formatted).toMatch(/June 15, 2030/)
    expect(formatted).toMatch(/UTC/)
    expect(formatted).not.toMatch(/Jun 15/)
  })
})

describe('buildLoginOtpEmailCopy', () => {
  test('subject and preview use localized copy and include TTL', async () => {
    const payload = mockPayload()
    const options: AccessSuiteConfig = {
      secret: 'x'.repeat(32),
      email: { locale: { defaultLocale: 'en' } },
    }
    const ctx = await resolveEmailRenderContext({
      payload,
      options: options.email ?? {},
      to: 'a@b.c',
      sendKind: 'otp',
      appName: 'Test CMS',
    })
    const copy = buildLoginOtpEmailCopy(ctx, 10)
    expect(copy.subject).toBe(emailTranslationsEn.loginOtpSubject)
    expect(copy.preview).toBe('Your code expires in 10 minutes')
    expect(copy.subject).not.toContain('Test CMS')
  })
})

describe('renderInvitationEmailWithContext', () => {
  test('html includes brand image src when configured', async () => {
    const payload = mockPayload()
    const options: AccessSuiteConfig = {
      secret: 'x'.repeat(32),
      email: {
        logo: {
          src: 'https://cdn.example/brand.png',
          alt: 'Brand',
        },
      },
    }
    const ctx = await resolveEmailRenderContext({
      payload,
      options: options.email ?? {},
      to: 'a@b.c',
      sendKind: 'invite',
      appName: 'Test CMS',
    })
    const { html, subject, text } = await renderInvitationEmailWithContext({
      ctx,
      payload,
      options,
      inviteUrl: 'https://cms.example.test/invite',
      expiresAt: new Date('2030-01-15T12:00:00.000Z'),
    })
    expect(html).toContain('https://cdn.example/brand.png')
    expect(html).not.toContain('data:image/png;base64,')
    expect(html).toContain('border-radius:6px')
    expect(html).toContain('border-radius:4px')
    expect(html).toContain('font-size:14px')
    expect(html).toContain('padding:12px 16px')
    expect(html).not.toContain('box-shadow')
    expect(html).toContain('Test CMS')
    expect(subject.length).toBeGreaterThan(0)
    expect(text).toContain('https://cms.example.test/invite')
  })

  test('renders the default Payload wordmark in both color schemes', async () => {
    const payload = mockPayload()
    const options: AccessSuiteConfig = {
      secret: 'x'.repeat(32),
      email: { themeMode: 'dark' },
    }
    const ctx = await resolveEmailRenderContext({
      payload,
      options: options.email ?? {},
      to: 'a@b.c',
      sendKind: 'invite',
      appName: 'Test CMS',
    })
    const { html } = await renderInvitationEmailWithContext({
      ctx,
      payload,
      options,
      inviteUrl: 'https://cms.example.test/invite',
      expiresAt: new Date('2030-01-15T12:00:00.000Z'),
    })

    expect(html).not.toContain('access-email-brand-name')
    expect(html.match(/<img [^>]*alt="Payload"/g)).toHaveLength(2)
    expect(html.match(/src="data:image\/png;base64,/g)).toHaveLength(2)
    expect(html).toContain('class="access-email-logo-light"')
    expect(html).toContain('class="access-email-logo-dark"')
    expect(html).toContain('.access-email-shell { background-color: #1F1F1F !important; }')
  })

  test('consumer templates control their own typography', async () => {
    const payload = mockPayload()
    const options: AccessSuiteConfig = {
      secret: 'x'.repeat(32),
      email: {
        templates: {
          invitation: ({ data, copy }) =>
            createElement(
              'div',
              { style: { fontFamily: 'Acme Sans, sans-serif' } },
              createElement('p', null, copy.title),
              createElement('a', { href: data.inviteUrl }, copy.cta)
            ),
        },
      },
    }
    const ctx = await resolveEmailRenderContext({
      payload,
      options: options.email ?? {},
      to: 'a@b.c',
      sendKind: 'invite',
      appName: 'Test CMS',
    })
    const { html } = await renderInvitationEmailWithContext({
      ctx,
      payload,
      options,
      inviteUrl: 'https://cms.example.test/invite',
      expiresAt: new Date('2030-01-15T12:00:00.000Z'),
    })
    expect(html).toContain('font-family:Acme Sans, sans-serif')
    expect(html).toContain('href="https://cms.example.test/invite"')
    expect(html).toContain('Acme Sans')
  })

  test('escapes configurable brand text while retaining the literal plain-text name', async () => {
    const payload = mockPayload({ defaultLocale: 'en' })
    const brandName = '<img src=x onerror=alert(1)>'
    const options: AccessSuiteConfig = { secret: 'x'.repeat(32), email: { brandName } }
    const ctx = await resolveEmailRenderContext({
      payload,
      options: options.email ?? {},
      to: 'a@b.c',
      sendKind: 'invite',
      appName: 'Test CMS',
    })
    const message = await renderInvitationEmailWithContext({
      ctx,
      payload,
      options,
      inviteUrl: 'https://cms.example.test/invite?token=synthetic',
      expiresAt: new Date('2030-01-15T12:00:00.000Z'),
    })

    expect(message.html).toContain('&lt;img')
    expect(message.html).not.toContain('<img src=x onerror=alert(1)>')
    expect(message.text).toContain(brandName)
    expect(message.html).toContain('href="https://cms.example.test/invite?token=synthetic"')
    expect(message.text).toContain('https://cms.example.test/invite?token=synthetic')
  })

  test('omits unsafe optional footer links', async () => {
    const payload = mockPayload({ defaultLocale: 'en' })
    const options: AccessSuiteConfig = {
      secret: 'x'.repeat(32),
      email: {
        theme: () => ({
          footer: {
            line: 'Synthetic footer',
            linkUrl: 'javascript:alert(1)',
            linkLabel: 'Open',
          },
        }),
      },
    }
    const ctx = await resolveEmailRenderContext({
      payload,
      options: options.email ?? {},
      to: 'a@b.c',
      sendKind: 'invite',
      appName: 'Test CMS',
    })
    const message = await renderInvitationEmailWithContext({
      ctx,
      payload,
      options,
      inviteUrl: 'https://cms.example.test/invite',
      expiresAt: new Date('2030-01-15T12:00:00.000Z'),
    })

    expect(message.html).toContain('Synthetic footer')
    expect(message.html).not.toContain('href="javascript:')
  })
})

describe('renderLoginOtpEmailWithContext', () => {
  test('html includes OTP code only (no magic link)', async () => {
    const payload = mockPayload({ adminRoute: '/', serverURL: 'http://localhost:4000' })
    const options: AccessSuiteConfig = { secret: 'x'.repeat(32) }
    const ctx = await resolveEmailRenderContext({
      payload,
      options: options.email ?? {},
      to: 'a@b.c',
      sendKind: 'otp',
      appName: 'Test CMS',
    })
    const { html, text } = await renderLoginOtpEmailWithContext({
      ctx,
      payload,
      options,
      otp: '0012',
      expiresInMinutes: 5,
    })
    expect(html).toContain('0012')
    expect(html).not.toContain('login?otp=')
    expect(text).toContain('0012')
    expect(text).not.toContain('login?otp=')
    expect((html.match(/0012/g) ?? []).length).toBe(1)

    const longOtp = '001234567890'
    const longOtpMessage = await renderLoginOtpEmailWithContext({
      ctx,
      payload,
      options,
      otp: longOtp,
      expiresInMinutes: 5,
    })
    expect(longOtpMessage.html).toContain('font-size:20px')
    expect((longOtpMessage.html.match(new RegExp(longOtp, 'g')) ?? []).length).toBe(1)
  })

  test('rejects unsafe action URL schemes', async () => {
    const payload = mockPayload({ defaultLocale: 'en' })
    const options: AccessSuiteConfig = { secret: 'x'.repeat(32) }
    const ctx = await resolveEmailRenderContext({
      payload,
      options: options.email ?? {},
      to: 'a@b.c',
      sendKind: 'reset',
      appName: 'Test CMS',
    })
    await expect(
      renderResetPasswordEmailWithContext({
        ctx,
        payload,
        options,
        resetUrl: 'javascript:alert(1)',
        expiresAt: new Date('2030-01-15T12:00:00.000Z'),
      })
    ).rejects.toThrow('transactional email action URL must be absolute HTTP(S)')
  })
})
