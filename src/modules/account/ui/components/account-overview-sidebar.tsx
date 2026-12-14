'use client'

import { FieldLabel } from '@payloadcms/ui'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { ChangePasswordDrawer } from '../drawer/change-password-drawer'
import type { AccountOverviewData } from './account-overview-panel'
import { AccountPanelLanguageSettings } from './account-panel-language-settings'
import { ReadOnlyTextInput } from './read-only-text-input'

type LanguageOption = { label: string; value: string }

type Props = {
  data: AccountOverviewData
  languageOptions: LanguageOption[]
  /** Renders the change-password action when set. */
  passwordChange?: { email: string } | null
}

const fieldStack = 'mb-[calc(var(--spacing-field,1.5rem)*1.5)] last:mb-0'

/** Sidebar column — same fields as `/collections/users/:id` account area (without Active). */
export function AccountOverviewSidebar({ data, languageOptions, passwordChange }: Props) {
  const { t } = useAccessSuiteTranslation()
  const roles = data.roleLabels.trim() || '—'

  return (
    <div className='document-fields__sidebar-wrap'>
      <div className='document-fields__sidebar'>
        <div className='document-fields__sidebar-fields'>
          <div className='render-fields'>
            <div className={fieldStack}>
              <FieldLabel label={t('accessSuite:rbac:fieldRole')} path='roles' required />
              <ReadOnlyTextInput path='roles' value={roles} />
            </div>
            <div className={fieldStack}>
              <FieldLabel
                label={t('accessSuite:rbac:accountFieldMemberSince')}
                path='memberSince'
              />
              <ReadOnlyTextInput path='memberSince' value={data.memberSince} />
            </div>
            <AccountPanelLanguageSettings languageOptions={languageOptions} />
            {passwordChange ? (
              <div className={`${fieldStack} pt-[var(--spacing-field,1.5rem)]`}>
                <ChangePasswordDrawer email={passwordChange.email} />
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
