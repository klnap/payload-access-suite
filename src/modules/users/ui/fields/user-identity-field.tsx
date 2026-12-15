'use client'

import { Button, FieldLabel, TextInput, useDocumentInfo, useField } from '@payloadcms/ui'
import type { ChangeEvent } from 'react'
import { useState } from 'react'
import { tv } from 'tailwind-variants'

import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { PadlockClosedIcon, PadlockOpenIcon } from '../../../../shared/ui/lock-icons'
import { UserAvatarMark } from '../../../../shared/ui/user-avatar-mark'

const lockToggleClassStyles = tv({
  base: [
    'absolute right-2 top-1/2 z-[1] flex h-8 w-8 -translate-y-1/2 items-center justify-center',
    'rounded-[var(--style-radius-s,4px)] border-0 bg-transparent p-0',
    'text-[var(--theme-elevation-600)] hover:bg-[var(--theme-elevation-100)] hover:text-[var(--theme-elevation-800)]',
    'focus-visible:bg-[var(--theme-elevation-100)] focus-visible:text-[var(--theme-elevation-800)]',
    '[&_svg]:block [&_svg]:h-[18px] [&_svg]:w-[18px]',
  ],
})

const lockToggleClass = lockToggleClassStyles()

/** User edit — avatar; first and last name locked until unlock icon; email read-only. */
export function UserIdentityField() {
  const { t } = useAccessSuiteTranslation()
  const { hasSavePermission } = useDocumentInfo()
  const first = useField<string>({ path: 'firstName' })
  const last = useField<string>({ path: 'lastName' })
  const { value: email } = useField<string>({ path: 'email' })
  const [unlocked, setUnlocked] = useState(false)
  const firstName = typeof first.value === 'string' ? first.value : ''
  const lastName = typeof last.value === 'string' ? last.value : ''
  const mail = typeof email === 'string' ? email : ''

  const lockLabel = unlocked
    ? t('accessSuite:rbac:userIdentityLock')
    : t('accessSuite:rbac:userIdentityUnlock')

  return (
    <div className='field-type flex flex-col items-start gap-4 sm:flex-row sm:gap-12 mb-[calc(var(--base)*0.5)]'>
      <UserAvatarMark firstName={firstName} lastName={lastName} fallback={mail} size='lg' />
      <div className='flex w-full min-w-0 flex-1 flex-col'>
        <div className='mb-[var(--spacing-field,1.5rem)] last:mb-0 flex flex-col gap-[var(--spacing-field,1.5rem)] sm:flex-row'>
          {(
            [
              ['firstName', 'accessSuite:rbac:fieldFirstName', firstName, first.setValue],
              ['lastName', 'accessSuite:rbac:fieldLastName', lastName, last.setValue],
            ] as const
          ).map(([path, label, value, setValue], index) => (
            <div className='min-w-0 flex-1' key={path}>
              <FieldLabel label={t(label)} path={path} required />
              <div className='relative w-full [&_.field-type.text]:m-0 [&_input]:pr-11'>
                <TextInput
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setValue(e.target.value)}
                  path={path}
                  readOnly={!unlocked || hasSavePermission === false}
                  required
                  value={value}
                />
                {index === 1 && hasSavePermission !== false ? (
                  <Button
                    aria-label={lockLabel}
                    buttonStyle='none'
                    className={lockToggleClass}
                    extraButtonProps={{ title: lockLabel }}
                    margin={false}
                    onClick={() => setUnlocked((v) => !v)}
                    type='button'
                  >
                    {unlocked ? <PadlockOpenIcon /> : <PadlockClosedIcon />}
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
        <div className='mb-[var(--spacing-field,1.5rem)] last:mb-0'>
          <FieldLabel label={t('accessSuite:rbac:fieldEmail')} path='email' />
          <TextInput onChange={() => undefined} path='email' readOnly value={mail} />
        </div>
      </div>
    </div>
  )
}
