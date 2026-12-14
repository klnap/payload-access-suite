/** Swap logos and surfaces for dark-mode clients and React Email's inversion preview. */
export const EMAIL_THEMED_LOGO_CLASS_LIGHT = 'access-email-logo-light'
export const EMAIL_THEMED_LOGO_CLASS_DARK = 'access-email-logo-dark'

const darkModeRules = `
.${EMAIL_THEMED_LOGO_CLASS_LIGHT} { display: none !important; max-height: 0 !important; overflow: hidden !important; }
.${EMAIL_THEMED_LOGO_CLASS_DARK} { display: block !important; max-height: none !important; overflow: visible !important; }
.access-email-body { background-color: #111111 !important; }
.access-email-body > table > tbody > tr > td { background-color: #111111 !important; }
.access-email-shell { background-color: #1F1F1F !important; }
.access-email-heading { color: #FAFAFA !important; }
.access-email-copy { color: #D4D4D4 !important; }
.access-email-muted { color: #B3B3B3 !important; }
.access-email-code { background-color: #2A2A2A !important; }
.access-email-button-cell { background-color: #FAFAFA !important; }
.access-email-primary-button { background-color: #FAFAFA !important; }
.access-email-primary-button { color: #171717 !important; }
`

const darkModeInversionRules = darkModeRules
  .trim()
  .split('\n')
  .map((rule) => `[data-applied-color-inversion] ${rule}`)
  .join('\n')

export function emailThemedLogoHeadStyles(themeMode: 'auto' | 'light' | 'dark'): string {
  const automaticDarkMode =
    themeMode === 'auto'
      ? `@media (prefers-color-scheme: dark) { ${darkModeRules} }`
      : themeMode === 'dark'
        ? darkModeRules
        : ''

  return `
.${EMAIL_THEMED_LOGO_CLASS_LIGHT} { display: block !important; }
.${EMAIL_THEMED_LOGO_CLASS_DARK} { display: none !important; mso-hide: all; }
${automaticDarkMode}
${darkModeInversionRules}
`.trim()
}
