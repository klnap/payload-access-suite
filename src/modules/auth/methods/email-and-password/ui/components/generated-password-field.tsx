'use client'

import { toast } from '@payloadcms/ui'
import { useCallback, useState } from 'react'
import { useAccessSuiteTranslation } from '../../../../../../shared/i18n/use-access-suite-translation'
import { IconActionButton } from '../../../../ui/components/icon-action-button'
import {
  IconPasswordHidden,
  IconPasswordVisible,
} from '../../../../ui/components/password-reveal-icons'

function IconCopy({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      className={className}
      fill='none'
      height='1em'
      stroke='currentColor'
      strokeLinecap='round'
      strokeLinejoin='round'
      strokeWidth={2}
      viewBox='0 0 24 24'
      width='1em'
      xmlns='http://www.w3.org/2000/svg'
    >
      <rect height='14' rx='2' ry='2' width='14' x='8' y='8' />
      <path d='M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2' />
    </svg>
  )
}

type Props = {
  label: string
  password: string
  className?: string
}

export function GeneratedPasswordField({ label, password, className }: Props) {
  const { t } = useAccessSuiteTranslation()
  const [revealed, setRevealed] = useState(false)
  const toggle = useCallback(() => setRevealed((v) => !v), [])

  const onCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(password)
      toast.success(t('accessSuite:rbac:clipboardCopied'))
    } catch {
      toast.error(t('accessSuite:rbac:clipboardCopyFailed'))
    }
  }, [password, t])

  const display = revealed ? password : '•'.repeat(Math.min(password.length, 24))

  return (
    <div
      className={
        className
          ? `access-generated-password-field ${className}`
          : 'access-generated-password-field'
      }
    >
      <span className='field-label'>{label}</span>
      <div className='access-generated-password-field__row'>
        <span
          className='access-generated-password-field__value'
          data-private
          data-revealed={revealed ? 'true' : 'false'}
        >
          {display}
        </span>
        <div className='access-generated-password-field__actions'>
          <IconActionButton
            aria-label={
              revealed
                ? t('accessSuite:views:password:revealHide')
                : t('accessSuite:views:password:revealShow')
            }
            onClick={toggle}
          >
            {revealed ? <IconPasswordVisible /> : <IconPasswordHidden />}
          </IconActionButton>
          <IconActionButton
            aria-label={t('accessSuite:rbac:passwordCopyAria')}
            onClick={() => void onCopy()}
          >
            <IconCopy />
          </IconActionButton>
        </div>
      </div>
    </div>
  )
}
