'use client'

import { FieldLabel } from '@payloadcms/ui'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { UserAvatarMark } from '../../../../shared/ui/user-avatar-mark'
import { ReadOnlyTextInput } from './read-only-text-input'

export type AccountOverviewData = {
  firstName: string
  lastName: string
  email: string
  roleLabels: string
  memberSince: string
}

type Props = {
  data: AccountOverviewData
}

const fieldStack = 'mb-[var(--spacing-field,1.5rem)] last:mb-0'

/** Account tab main column — identity row only (sidebar is `AccountOverviewSidebar`). */
export function AccountOverviewPanel({ data }: Props) {
  const { t } = useAccessSuiteTranslation()
  const firstName = data.firstName.trim() || '—'
  const lastName = data.lastName.trim() || '—'
  const email = data.email.trim() || '—'

  return (
    <section className='field-type' aria-labelledby='access-account-overview-heading'>
      <h2 className='sr-only' id='access-account-overview-heading'>
        {t('accessSuite:rbac:accountNav')}
      </h2>
      <div className='field-type flex flex-col items-start gap-4 sm:flex-row sm:gap-12 mb-[calc(var(--base)*0.5)]'>
        <UserAvatarMark
          fallback={data.email}
          firstName={data.firstName}
          lastName={data.lastName}
          size='lg'
        />
        <div className='flex w-full min-w-0 flex-1 flex-col'>
          <div
            className={`${fieldStack} flex flex-col gap-[var(--spacing-field,1.5rem)] sm:flex-row`}
          >
            <div className='min-w-0 flex-1'>
              <FieldLabel label={t('accessSuite:rbac:fieldFirstName')} path='firstName' required />
              <ReadOnlyTextInput path='firstName' value={firstName} />
            </div>
            <div className='min-w-0 flex-1'>
              <FieldLabel label={t('accessSuite:rbac:fieldLastName')} path='lastName' required />
              <ReadOnlyTextInput path='lastName' value={lastName} />
            </div>
          </div>
          <div className={fieldStack}>
            <FieldLabel label={t('accessSuite:rbac:fieldEmail')} path='email' />
            <ReadOnlyTextInput path='email' value={email} />
          </div>
        </div>
      </div>
    </section>
  )
}
