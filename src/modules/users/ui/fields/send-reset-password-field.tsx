'use client'

import {
  Button,
  ConfirmationModal,
  LoadingOverlayToggle,
  useDocumentInfo,
  useFormFields,
  useModal,
} from '@payloadcms/ui'
import { Fragment, useState } from 'react'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { notifyPasswordEmailRequest } from '../../../../shared/ui/notify-password-email'
import { SecurityActionRow } from '../../../../shared/ui/security-action-row'
import { sendUserPasswordReset } from '../api/send-reset-password-api'

const confirmModalSlug = 'access-send-reset-password-confirm'

/** Users edit Security tab — send Better Auth password reset email. */
export function SendResetPasswordField() {
  const { id, docPermissions } = useDocumentInfo()
  const { t } = useAccessSuiteTranslation()
  const { openModal } = useModal()
  const [busy, setBusy] = useState(false)

  const email = useFormFields(([fields]) =>
    fields.email?.value != null ? String(fields.email.value) : ''
  )

  const userId = id != null ? String(id) : ''
  const canUpdate = Boolean(docPermissions?.update)

  if (!userId || !canUpdate) return null

  const onConfirmSend = async () => {
    if (busy) return
    setBusy(true)
    try {
      await notifyPasswordEmailRequest(t, () => sendUserPasswordReset({ userId }))
    } finally {
      setBusy(false)
    }
  }

  const confirmBody = email
    ? t('accessSuite:rbac:sendResetPasswordConfirmBodyWithEmail', { email })
    : t('accessSuite:rbac:sendResetPasswordConfirmBody')

  return (
    <Fragment>
      <SecurityActionRow
        action={
          <Button
            buttonStyle='primary'
            disabled={busy}
            onClick={() => openModal(confirmModalSlug)}
            size='medium'
            type='button'
          >
            {t('accessSuite:rbac:sendResetPassword')}
          </Button>
        }
        description={t('accessSuite:rbac:sendResetPasswordRowDescription')}
        title={t('accessSuite:rbac:sendResetPasswordRowTitle')}
      />
      <LoadingOverlayToggle
        loadingText={t('accessSuite:rbac:sendResetPasswordSending')}
        name='access-send-reset-password'
        show={busy}
      />
      <ConfirmationModal
        body={confirmBody}
        cancelLabel={t('general:cancel')}
        confirmLabel={t('accessSuite:rbac:sendResetPassword')}
        confirmingLabel={t('accessSuite:rbac:sendResetPasswordSending')}
        heading={t('accessSuite:rbac:sendResetPasswordConfirmHeading')}
        modalSlug={confirmModalSlug}
        onConfirm={onConfirmSend}
      />
    </Fragment>
  )
}
