import { Text } from '@react-email/components'
import { Email } from '../../../../../shared/email/layout/email'
import { EmailLayout } from '../../../../../shared/email/layout/email-layout'
import { EmailOtpCode } from '../../../../../shared/email/layout/email-otp-code'
import type { EmailRenderProps } from '../../../../../shared/email/types'

export type LoginOtpEmailProps = EmailRenderProps<'login-otp'>

export function LoginOtpEmail({ data, copy, brand, theme, locale, themeMode }: LoginOtpEmailProps) {
  return (
    <EmailLayout
      preview={copy.preview}
      appName={data.appName}
      locale={locale}
      brand={brand}
      theme={theme}
      themeMode={themeMode}
      footerLine={copy.footerLine}
    >
      <Email.Title theme={theme}>{copy.title}</Email.Title>
      <Email.Description>{copy.body}</Email.Description>
      <Email.Content>
        <Text
          className='access-email-muted'
          style={{
            color: theme.colors.muted,
            fontSize: '14px',
            fontWeight: 500,
            lineHeight: '20px',
            margin: '0 0 8px',
            textAlign: 'left',
          }}
        >
          {copy.otpLabel}
        </Text>
        <EmailOtpCode otp={data.otp} theme={theme} />
      </Email.Content>
      {copy.expiresLine ? <Email.Meta theme={theme}>{copy.expiresLine}</Email.Meta> : null}
    </EmailLayout>
  )
}
