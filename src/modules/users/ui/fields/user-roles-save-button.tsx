'use client'

import {
  ConfirmationModal,
  FormSubmit,
  SaveButton,
  useAuth,
  useDocumentInfo,
  useEditDepth,
  useForm,
  useFormFields,
  useHotkey,
  useModal,
} from '@payloadcms/ui'
import type { SaveButtonClientProps } from 'payload'
import { isSuperAdminRole } from '../../../../core/rbac/is-super-admin-role'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { useDocumentValidation } from '../../../../shared/ui/use-document-validation'
import { roleIdsOf } from '../../collections/patch/helpers'

export function UserRolesSaveButton(props: SaveButtonClientProps) {
  useDocumentValidation()
  const { user } = useAuth()
  const { data, initialData, uploadStatus } = useDocumentInfo()
  const roles = useFormFields(([fields]) => fields.roles?.value)
  const { submit } = useForm()
  const { openModal } = useModal()
  const { t } = useAccessSuiteTranslation()
  const editDepth = useEditDepth()
  const modalSlug = `confirm-super-admin-membership-${editDepth}`
  const callerRoles: unknown = user?.roles
  const systemRole = Array.isArray(callerRoles) ? callerRoles.find(isSuperAdminRole) : undefined
  const [systemRoleId] = roleIdsOf([systemRole])
  const hadMembership =
    systemRoleId != null && roleIdsOf((data ?? initialData)?.roles).includes(systemRoleId)
  const hasMembership = systemRoleId != null && roleIdsOf(roles).includes(systemRoleId)
  const membershipChanged = roles !== undefined && hadMembership !== hasMembership

  useHotkey({ cmdCtrlKey: true, editDepth, keyCodes: ['s'] }, (event) => {
    if (!membershipChanged) return
    event.preventDefault()
    event.stopPropagation()
    if (uploadStatus !== 'uploading') openModal(modalSlug)
  })

  if (!membershipChanged) return <SaveButton {...props} />
  return (
    <>
      <FormSubmit
        buttonId='action-save'
        disabled={uploadStatus === 'uploading'}
        onClick={() => openModal(modalSlug)}
        size='medium'
        type='button'
      >
        {props.label ?? t('general:save' as never)}
      </FormSubmit>
      <ConfirmationModal
        body={t(
          hasMembership
            ? 'accessSuite:rbac:grantSuperAdminConfirm'
            : 'accessSuite:rbac:revokeSuperAdminConfirm'
        )}
        heading={t('accessSuite:rbac:changeSuperAdminMembership')}
        modalSlug={modalSlug}
        onConfirm={async () => {
          await submit()
        }}
      />
    </>
  )
}
