'use client'

import { FieldLabel, ReactSelect, toast, useTranslation } from '@payloadcms/ui'
import { useRouter } from 'next/navigation'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'

type LanguageOption = { label: string; value: string }

type Props = {
  languageOptions: LanguageOption[]
}

/** Admin UI language — `/account` overview sidebar. */
export function AccountPanelLanguageSettings({ languageOptions }: Props) {
  const router = useRouter()
  const { i18n, switchLanguage } = useTranslation()
  const { t } = useAccessSuiteTranslation()

  if (languageOptions.length <= 1) return null

  return (
    <div className='field-type select mb-[calc(var(--spacing-field,1.5rem)*1.5)] last:mb-0'>
      <FieldLabel
        htmlFor='language-select'
        label={t('accessSuite:rbac:accountLanguage')}
        path='language'
      />
      <div className='field-type__wrap'>
        <ReactSelect
          inputId='language-select'
          isClearable={false}
          onChange={(option) => {
            const selected = (Array.isArray(option) ? option[0] : option) as
              | LanguageOption
              | null
              | undefined
            if (!selected?.value || switchLanguage == null) return
            if (selected.value === i18n.language) return
            void switchLanguage(selected.value as Parameters<typeof switchLanguage>[0])
              .then(() => router.refresh())
              .catch((error: unknown) =>
                toast.error(error instanceof Error ? error.message : String(error))
              )
          }}
          options={languageOptions}
          value={languageOptions.find((language) => language.value === i18n.language)}
        />
      </div>
    </div>
  )
}
