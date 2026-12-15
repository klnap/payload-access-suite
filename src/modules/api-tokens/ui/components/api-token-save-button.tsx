'use client'

import {
  Button,
  ConfirmationModal,
  Drawer,
  SaveButton,
  toast,
  useConfig,
  useDocumentInfo,
  useDrawerSlug,
  useFormFields,
  useFormModified,
  useModal,
} from '@payloadcms/ui'
import { useRouter } from 'next/navigation'
import type { SaveButtonClientProps } from 'payload'
import { useEffect, useState } from 'react'
import { tAccessSuite } from '../../../../shared/i18n/t-access-suite'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { requestApiTokenIssue } from '../issue-api-token-request'
import { useCanIssue } from '../use-can-issue'
import { TokenDisclosure } from './token-disclosure'

type FieldState = { value?: unknown }
type FormState = Record<string, FieldState | undefined>

export function ApiTokenSaveButton(props: SaveButtonClientProps) {
  const { id, hasSavePermission } = useDocumentInfo()
  const { config } = useConfig()
  const router = useRouter()
  const { openModal, closeModal, modalState } = useModal()
  const modalSlug = useDrawerSlug('access-suite-api-token-one-time-secret')
  const visible = Boolean(modalState[modalSlug]?.isOpen)
  const modified = useFormModified()
  const canIssue = useCanIssue()
  const { t } = useAccessSuiteTranslation()
  const fields = useFormFields(([state]) => state as FormState)
  const [token, setToken] = useState('')
  const [createdId, setCreatedId] = useState<string | number | null>(null)

  const [pending, setPending] = useState(false)
  const status = fields.status?.value
  const canEdit = status === 'active' && hasSavePermission !== false

  useEffect(() => {
    if (!visible && token) {
      setToken('')
      router.refresh()
    }
  }, [visible, token, router])

  const revoke = async () => {
    if (!id || !canEdit || modified) return
    try {
      const apiPath = config.routes.api.replace(/\/$/, '')
      const response = await fetch(`${apiPath}/api-tokens/${id}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revoke: true }),
      })
      if (!response.ok) {
        toast.error(tAccessSuite(t, 'accessSuite:rbac:apiTokenRevokeFailed'))
        return
      }
      toast.success(tAccessSuite(t, 'accessSuite:rbac:apiTokenRevoked'))
      router.refresh()
    } catch {
      toast.error(tAccessSuite(t, 'accessSuite:rbac:apiTokenRevokeFailed'))
    }
  }

  const issue = async () => {
    if (!canIssue || pending || (id && (!canEdit || modified))) return
    setPending(true)

    try {
      const result = await requestApiTokenIssue(
        config.routes.api,
        id
          ? { rotateTokenId: id }
          : {
              name: fields.name?.value,
              expiresAt: fields.expiresAt?.value,
              description: fields.description?.value,
              permissions: fields.permissions?.value,
            }
      )
      toast.success(
        id ? t('accessSuite:rbac:apiTokenRotated') : t('accessSuite:rbac:apiTokenCreatedHeading')
      )
      setCreatedId(result.id)
      setToken(result.token)
      openModal(modalSlug)
    } catch {
      if (id) toast.error(t('accessSuite:rbac:apiTokenRotateFailed'))
      else toast.error(tAccessSuite(t, 'accessSuite:rbac:apiTokenSaveFailed'))
    } finally {
      setPending(false)
    }
  }

  const continueToDocument = () => {
    const destination = `${config.routes.admin.replace(/\/$/, '')}/collections/api-tokens/${createdId}`
    setToken('')
    closeModal(modalSlug)
    router.push(destination)
  }

  return (
    <>
      {!id ? (
        <Button buttonStyle='primary' disabled={pending} onClick={issue} type='button'>
          {pending
            ? tAccessSuite(t, 'accessSuite:rbac:apiTokenCreating')
            : tAccessSuite(t, 'accessSuite:rbac:apiTokenCreateSubmit')}
        </Button>
      ) : null}
      {id && canEdit ? (
        <>
          <SaveButton {...props} />
          {canIssue ? (
            <>
              <Button
                buttonStyle='secondary'
                disabled={modified || pending || !!token}
                onClick={() => openModal('access-suite-api-token-rotate')}
                type='button'
              >
                {t('accessSuite:rbac:apiTokenRotate')}
              </Button>
              <ConfirmationModal
                modalSlug='access-suite-api-token-rotate'
                heading={t('accessSuite:rbac:apiTokenRotateHeading')}
                body={t('accessSuite:rbac:apiTokenRotateWarning')}
                confirmLabel={t('accessSuite:rbac:apiTokenRotateConfirm')}
                confirmingLabel={t('accessSuite:rbac:apiTokenRotating')}
                onConfirm={issue}
              />
            </>
          ) : null}
          <Button
            buttonStyle='secondary'
            disabled={modified || pending || !!token}
            onClick={() => openModal('access-suite-api-token-revoke')}
            type='button'
          >
            {tAccessSuite(t, 'accessSuite:rbac:apiTokenRevoke')}
          </Button>
          <ConfirmationModal
            modalSlug='access-suite-api-token-revoke'
            heading={tAccessSuite(t, 'accessSuite:rbac:apiTokenRevokeHeading')}
            body={tAccessSuite(t, 'accessSuite:rbac:apiTokenRevokeWarning')}
            cancelLabel={tAccessSuite(t, 'accessSuite:rbac:apiTokenRevokeCancel')}
            confirmLabel={tAccessSuite(t, 'accessSuite:rbac:apiTokenRevokeConfirm')}
            confirmingLabel={tAccessSuite(t, 'accessSuite:rbac:apiTokenRevoking')}
            onConfirm={revoke}
          />
        </>
      ) : null}

      <Drawer
        slug={modalSlug}
        title={
          id ? t('accessSuite:rbac:apiTokenRotated') : t('accessSuite:rbac:apiTokenCreatedHeading')
        }
      >
        {token ? <TokenDisclosure token={token} onDone={continueToDocument} /> : null}
      </Drawer>
    </>
  )
}
