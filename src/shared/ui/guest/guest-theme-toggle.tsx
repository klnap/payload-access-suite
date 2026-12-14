'use client'

import { Button, useTheme } from '@payloadcms/ui'
import { useCallback } from 'react'

import { useAccessSuiteTranslation } from '../../i18n/use-access-suite-translation'
import { GuestThemeIcon } from './guest-theme-icon'
import { useGuestPageTheme } from './use-guest-page-theme'

/** Fixed theme control at the inline end of unauthenticated Payload Admin views. */
export function GuestThemeToggle() {
  const { setTheme } = useTheme()
  const resolved = useGuestPageTheme()
  const { t } = useAccessSuiteTranslation()
  const next = resolved === 'dark' ? 'light' : 'dark'

  const toggle = useCallback(() => setTheme(next), [next, setTheme])

  const label = t(
    next === 'light'
      ? 'accessSuite:views:themeToggle:switchToLight'
      : 'accessSuite:views:themeToggle:switchToDark'
  )

  return (
    <Button
      aria-label={label}
      buttonStyle='none'
      className='access-guest-theme-toggle'
      extraButtonProps={{ title: label }}
      margin={false}
      onClick={toggle}
      size='small'
      type='button'
    >
      <GuestThemeIcon className='access-guest-theme-toggle__icon' theme={next} />
    </Button>
  )
}
