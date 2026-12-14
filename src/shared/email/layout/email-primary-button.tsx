import type { EmailThemeResolved } from '../types'

type Props = {
  href: string
  theme: EmailThemeResolved
  children: string
}

function safeActionHref(href: string): string {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    throw new Error('payload-access-suite: transactional email action URL must be absolute HTTP(S)')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('payload-access-suite: transactional email action URL must be absolute HTTP(S)')
  }
  return href
}

/** Table-backed button keeps the action usable in conservative email clients. */
export function EmailPrimaryButton({ href, theme, children }: Props) {
  const safeHref = safeActionHref(href)
  return (
    <table
      role='presentation'
      border={0}
      cellPadding={0}
      cellSpacing={0}
      width='100%'
      style={{ borderCollapse: 'separate', margin: 0, width: '100%' }}
    >
      <tbody>
        <tr>
          <td
            className='access-email-button-cell'
            align='center'
            style={{
              backgroundColor: theme.colors.buttonPrimaryBackground,
              borderRadius: '4px',
              textAlign: 'left',
            }}
          >
            <a
              href={safeHref}
              className='access-email-primary-button'
              style={{
                backgroundColor: theme.colors.buttonPrimaryBackground,
                borderRadius: '4px',
                color: theme.colors.buttonPrimaryForeground,
                display: 'inline-block',
                fontFamily: 'inherit',
                boxSizing: 'border-box',
                fontSize: '14px',
                fontWeight: 500,
                lineHeight: '20px',
                padding: '12px 16px',
                width: '100%',
                textAlign: 'center',
                textDecoration: 'none',
              }}
            >
              {children}
            </a>
          </td>
        </tr>
      </tbody>
    </table>
  )
}
