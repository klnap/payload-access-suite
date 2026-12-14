import { Email } from '../../../shared/email/layout/email'
import { EmailLayout } from '../../../shared/email/layout/email-layout'
import { EmailPrimaryButton } from '../../../shared/email/layout/email-primary-button'
import type { EmailRenderProps } from '../../../shared/email/types'

export type InvitationEmailProps = EmailRenderProps<'invitation'>

export function InvitationEmail({
  data,
  copy,
  brand,
  theme,
  locale,
  themeMode,
}: InvitationEmailProps) {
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
        <EmailPrimaryButton href={data.inviteUrl} theme={theme}>
          {copy.cta}
        </EmailPrimaryButton>
      </Email.Content>
      {copy.expiresLine ? <Email.Meta theme={theme}>{copy.expiresLine}</Email.Meta> : null}
    </EmailLayout>
  )
}
