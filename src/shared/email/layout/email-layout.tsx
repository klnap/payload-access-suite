import { Body, Container, Head, Html, Link, Preview, Section, Text } from '@react-email/components'
import type { ReactNode } from 'react'
import { emailDesign } from '../theme/email-design-tokens'
import type { EmailBrand, EmailThemeResolved } from '../types'
import { EmailLogo } from './email-logo'
import { emailThemedLogoHeadStyles } from './email-themed-logo-styles'

export type EmailLayoutProps = {
  preview: string
  appName: string
  locale?: string
  brand: EmailBrand
  theme: EmailThemeResolved
  themeMode?: 'auto' | 'light' | 'dark'
  footerLine?: string
  children: ReactNode
}

const RESPONSIVE_STYLES = `@media only screen and (max-width: 520px) {
  .access-email-brand, .access-email-content, .access-email-footer {
    padding-left: ${emailDesign.layout.contentPaddingXMobile}px !important;
    padding-right: ${emailDesign.layout.contentPaddingXMobile}px !important;
  }
}`

function safeFooterHref(url: string | undefined): string | undefined {
  if (!url) return undefined
  return /^https?:\/\//i.test(url) ? url : undefined
}

export function EmailLayout({
  preview,
  appName,
  locale = 'en',
  brand,
  theme,
  themeMode = 'auto',
  footerLine,
  children,
}: EmailLayoutProps) {
  const { colors } = theme
  const footer = theme.footer
  const footerHref = safeFooterHref(footer?.linkUrl)
  const effectiveFooterLine = footerLine ?? footer?.line
  const hasLogo = brand.kind === 'image'

  return (
    <Html lang={locale}>
      <Head>
        <meta name='color-scheme' content='light dark' />
        <meta name='supported-color-schemes' content='light dark' />
        <style
          dangerouslySetInnerHTML={{
            __html: `${RESPONSIVE_STYLES}\n${emailThemedLogoHeadStyles(themeMode)}`,
          }}
        />
      </Head>
      <Preview>{preview}</Preview>
      <Body
        className='access-email-body'
        style={{
          backgroundColor: colors.background,
          color: colors.primary,
          fontFamily:
            'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
          margin: 0,
          padding: `${emailDesign.layout.outerPaddingY}px ${emailDesign.layout.outerPaddingX}px`,
        }}
      >
        <Container
          className='access-email-shell'
          width={colors.containerMaxWidth}
          style={{
            width: '100%',
            maxWidth: colors.containerMaxWidth,
            margin: '0 auto',
            padding: 0,
            backgroundColor: colors.surface,
            borderRadius: `${emailDesign.layout.containerRadius}px`,
          }}
        >
          {hasLogo ? (
            <Section
              className='access-email-brand'
              style={{
                padding: `${emailDesign.layout.brandPaddingTop}px ${emailDesign.layout.contentPaddingX}px 0`,
                textAlign: 'center',
              }}
            >
              <EmailLogo brand={brand} brandName={appName} />
            </Section>
          ) : null}

          <Section
            className='access-email-content'
            style={{
              paddingTop: `${hasLogo ? emailDesign.layout.contentPaddingTop : emailDesign.layout.contentPaddingTopWithoutLogo}px`,
              paddingRight: `${emailDesign.layout.contentPaddingX}px`,
              paddingBottom: effectiveFooterLine
                ? 0
                : `${emailDesign.layout.contentPaddingBottom}px`,
              paddingLeft: `${emailDesign.layout.contentPaddingX}px`,
              textAlign: 'left',
            }}
          >
            {children}
          </Section>

          {effectiveFooterLine ? (
            <Section
              className='access-email-footer'
              style={{
                padding: `${emailDesign.layout.footerPaddingTop}px ${emailDesign.layout.contentPaddingX}px ${emailDesign.layout.contentPaddingBottom}px`,
                textAlign: 'left',
              }}
            >
              <Text
                className='access-email-muted'
                style={{
                  color: colors.muted,
                  fontSize: `${emailDesign.typography.metadataSize}px`,
                  lineHeight: `${emailDesign.typography.metadataLineHeight}px`,
                  margin: 0,
                  textAlign: 'left',
                }}
              >
                {effectiveFooterLine}
                {footerHref && footer?.linkLabel ? (
                  <>
                    {' '}
                    <Link
                      href={footerHref}
                      style={{ color: colors.muted, textDecoration: 'underline' }}
                    >
                      {footer.linkLabel}
                    </Link>
                  </>
                ) : null}
              </Text>
            </Section>
          ) : null}
        </Container>
      </Body>
    </Html>
  )
}
