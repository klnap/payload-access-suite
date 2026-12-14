'use client'

import {
  Button,
  ConfirmationModal,
  LoadingOverlayToggle,
  toast,
  useDocumentInfo,
  useField,
  useFormFields,
  useModal,
} from '@payloadcms/ui'
import { Fragment, useState } from 'react'
import { tAccessSuite } from '../../../../shared/i18n/t-access-suite'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { resendInvite } from '../drawer/invite-api'

const confirmModalSlug = 'access-invite-renew-confirm'

/** Sidebar: resend the invitation email after confirmation. Available for pending and expired invitations. */
export function InvitationRenewField() {
  const { t } = useAccessSuiteTranslation()
  const { id } = useDocumentInfo()
  const status = useFormFields(([fields]) =>
    fields.status?.value != null ? String(fields.status.value) : ''
  )
  const { setValue: setExpiresAt } = useField<string>({ path: 'expiresAt' })
  const { setValue: setStatus } = useField<string>({ path: 'status' })
  const invitationId = id != null ? String(id) : ''
  const resendable = status === 'pending' || status === 'expired'
  const { openModal } = useModal()
  const [busy, setBusy] = useState(false)

  if (!resendable) return null

  const onRenew = async () => {
    if (!invitationId || busy) return
    setBusy(true)
    try {
      // The new token is sent to the invitee's mailbox only. The old token stops working.
      const result = await resendInvite({ invitationId, sendEmail: true })
      if (result.expiresAt) setExpiresAt(result.expiresAt, true)
      if (status === 'expired') setStatus('pending', true)
      toast.success(tAccessSuite(t, 'accessSuite:rbac:inviteRenewSuccess'))
    } catch {
      toast.error(tAccessSuite(t, 'accessSuite:rbac:inviteRenewFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Fragment>
      <div className='field-type mt-20 [&_.btn]:m-0 [&_.btn]:w-full'>
        <LoadingOverlayToggle
          loadingText={tAccessSuite(t, 'accessSuite:rbac:inviteRenewingOverlay')}
          name='access-invite-renew'
          show={busy}
        />
        <Button
          buttonStyle='primary'
          disabled={busy || !invitationId}
          onClick={() => openModal(confirmModalSlug)}
          type='button'
        >
          {busy
            ? tAccessSuite(t, 'accessSuite:rbac:inviteRenewing')
            : tAccessSuite(t, 'accessSuite:rbac:inviteRenewButton')}
        </Button>
      </div>
      <ConfirmationModal
        body={tAccessSuite(t, 'accessSuite:rbac:inviteRenewConfirmBody')}
        cancelLabel={t('general:cancel')}
        confirmLabel={tAccessSuite(t, 'accessSuite:rbac:inviteRenewButton')}
        confirmingLabel={tAccessSuite(t, 'accessSuite:rbac:inviteRenewing')}
        heading={tAccessSuite(t, 'accessSuite:rbac:inviteRenewConfirmHeading')}
        modalSlug={confirmModalSlug}
        onConfirm={onRenew}
      />
    </Fragment>
  )
}
