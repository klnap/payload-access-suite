'use client'

import { Button, toast } from '@payloadcms/ui'

import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'

export function TokenDisclosure({ token, onDone }: { token: string; onDone: () => void }) {
  const { t } = useAccessSuiteTranslation()

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(token)

      toast.success(t('accessSuite:rbac:clipboardCopied'))
    } catch {
      toast.error(t('accessSuite:rbac:apiTokenCopyFailed'))
    }
  }

  return (
    <div className='flex min-w-0 flex-col gap-5'>
      <p className='m-0'>{t('accessSuite:rbac:apiTokenCreatedWarning')}</p>
      <code
        data-private
        className='block w-full select-all break-all rounded-[var(--style-radius-s)] bg-[var(--theme-elevation-50)] p-3 font-mono text-sm'
      >
        {token}
      </code>

      <pre className='m-0 overflow-x-auto font-mono text-sm'>
        {t('accessSuite:rbac:apiTokenBearerExample')}
      </pre>
      <div className='flex flex-wrap gap-3'>
        <Button margin={false} onClick={copy} type='button'>
          {t('accessSuite:rbac:apiTokenCopy')}
        </Button>
        <Button margin={false} buttonStyle='secondary' onClick={onDone} type='button'>
          {t('accessSuite:rbac:apiTokenDone')}
        </Button>
      </div>
    </div>
  )
}
