import { Section, Text } from '@react-email/components'
import type { EmailThemeResolved } from '../types'

type Props = {
  otp: string
  theme: EmailThemeResolved
}

/** A single unbroken text node keeps selecting and copying the code predictable. */
export function EmailOtpCode({ otp, theme }: Props) {
  const fontSize = Math.max(16, Math.min(30, Math.floor(240 / Math.max(otp.length, 1))))

  return (
    <Section
      className='access-email-code'
      style={{
        backgroundColor: theme.colors.sectionBackground,
        borderRadius: '4px',
        margin: 0,
        padding: '15px 12px',
        textAlign: 'center',
        width: '100%',
      }}
    >
      <Text
        className='access-email-heading'
        style={{
          color: theme.colors.primary,
          fontFamily: "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace",
          fontSize: `${fontSize}px`,
          fontWeight: 500,
          letterSpacing: '0.12em',
          lineHeight: '34px',
          margin: 0,
          textAlign: 'center',
          userSelect: 'all',
          WebkitUserSelect: 'all',
        }}
      >
        {otp}
      </Text>
    </Section>
  )
}
