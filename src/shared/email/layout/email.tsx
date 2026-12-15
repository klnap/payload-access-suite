import { Heading, Section, Text } from '@react-email/components'
import type { ReactNode } from 'react'
import { emailDesign } from '../theme/email-design-tokens'
import type { EmailThemeResolved } from '../types'

type ThemedTextProps = {
  children: ReactNode
  theme: EmailThemeResolved
}

function EmailTitle({ children, theme }: ThemedTextProps) {
  return (
    <Heading
      as='h1'
      className='access-email-heading'
      style={{
        color: theme.colors.primary,
        fontSize: `${emailDesign.typography.headingSize}px`,
        fontWeight: 500,
        letterSpacing: '-0.6px',
        lineHeight: `${emailDesign.typography.headingLineHeight}px`,
        margin: 0,
        textAlign: 'left',
      }}
    >
      {children}
    </Heading>
  )
}

function EmailDescription({ children }: { children: ReactNode }) {
  return (
    <Text
      className='access-email-copy'
      style={{
        color: emailDesign.colors.body,
        fontSize: `${emailDesign.typography.bodySize}px`,
        fontWeight: 400,
        lineHeight: `${emailDesign.typography.bodyLineHeight}px`,
        margin: '12px 0 0',
        textAlign: 'left',
      }}
    >
      {children}
    </Text>
  )
}

function EmailContent({ children }: { children: ReactNode }) {
  return <Section style={{ margin: '32px 0 0', textAlign: 'left' }}>{children}</Section>
}

function EmailMeta({ children, theme }: ThemedTextProps) {
  return (
    <Text
      className='access-email-muted'
      style={{
        color: theme.colors.muted,
        fontSize: `${emailDesign.typography.metadataSize}px`,
        lineHeight: `${emailDesign.typography.metadataLineHeight}px`,
        margin: '24px 0 0',
        textAlign: 'left',
      }}
    >
      {children}
    </Text>
  )
}

export const Email = {
  Title: EmailTitle,
  Description: EmailDescription,
  Content: EmailContent,
  Meta: EmailMeta,
}
