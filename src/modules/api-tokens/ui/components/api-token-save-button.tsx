'use client'

import {
  Button,
  Modal,
  SaveButton,
  useConfig,
  useDocumentInfo,
  useFormFields,
  useModal,
} from '@payloadcms/ui'
import { useRouter } from 'next/navigation'
import type { SaveButtonClientProps } from 'payload'
import { useState } from 'react'
import { tAccessSuite } from '../../../../shared/i18n/t-access-suite'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { requestApiTokenIssue } from '../issue-api-token-request'

const modalSlug = 'access-suite-api-token-one-time-secret'

type FieldState = { value?: unknown }
type FormState = Record<string, FieldState | undefined>

export function ApiTokenSaveButton(props: SaveButtonClientProps) {
  const { id } = useDocumentInfo()
  const { config } = useConfig()
  const router = useRouter()
  const { openModal, closeModal } = useModal()
  const { t } = useAccessSuiteTranslation()
  const fields = useFormFields(([state]) => state as FormState)
  const [token, setToken] = useState('')
  const [createdId, setCreatedId] = useState<string | number | null>(null)
  const [error, setError] = useState('')
  const [copyError, setCopyError] = useState(false)
  const [pending, setPending] = useState(false)
  const [revokePending, setRevokePending] = useState(false)
  const [revokeError, setRevokeError] = useState('')
  const status = fields.status?.value

  const revoke = async () => {
    if (!id || revokePending) return
    setRevokePending(true)
    setRevokeError('')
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
        setRevokeError(tAccessSuite(t, 'accessSuite:rbac:apiTokenRevokeFailed'))
        return
      }
      closeModal('access-suite-api-token-revoke')
      router.refresh()
    } catch {
      setRevokeError(tAccessSuite(t, 'accessSuite:rbac:apiTokenRevokeFailed'))
    } finally {
      setRevokePending(false)
    }
  }

  const issue = async () => {
    if (pending) return
    setPending(true)
    setError('')
    try {
      const result = await requestApiTokenIssue(config.routes.api, {
        name: fields.name?.value,
        expiresAt: fields.expiresAt?.value,
        description: fields.description?.value,
        permissions: fields.permissions?.value,
      })
      if (!result.ok) {
        setError(result.error ?? tAccessSuite(t, 'accessSuite:rbac:apiTokenSaveFailed'))
        return
      }
      setCreatedId(result.id)
      setToken(result.token)
      openModal(modalSlug)
    } catch {
      setError(tAccessSuite(t, 'accessSuite:rbac:apiTokenSaveFailed'))
    } finally {
      setPending(false)
    }
  }

  const dismiss = () => {
    setToken('')
    setCopyError(false)
    closeModal(modalSlug)
  }

  const continueToDocument = () => {
    const destination = `${config.routes.admin.replace(/\/$/, '')}/collections/api-tokens/${createdId}`
    dismiss()
    router.push(destination)
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(token)
      setCopyError(false)
    } catch {
      setCopyError(true)
    }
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
      {id ? (
        <>
          <SaveButton {...props} />
          {status === 'active' ? (
            <Button
              buttonStyle='secondary'
              onClick={() => openModal('access-suite-api-token-revoke')}
              type='button'
            >
              {tAccessSuite(t, 'accessSuite:rbac:apiTokenRevoke')}
            </Button>
          ) : null}
          {revokeError ? <p role='alert'>{revokeError}</p> : null}
          <Modal
            closeOnBlur={false}
            onClose={() => setRevokeError('')}
            slug='access-suite-api-token-revoke'
          >
            <div className='modal__content'>
              <h2>{tAccessSuite(t, 'accessSuite:rbac:apiTokenRevokeHeading')}</h2>
              <p>{tAccessSuite(t, 'accessSuite:rbac:apiTokenRevokeWarning')}</p>
              <div className='modal__controls'>
                <Button
                  disabled={revokePending}
                  onClick={() => closeModal('access-suite-api-token-revoke')}
                  type='button'
                >
                  {tAccessSuite(t, 'accessSuite:rbac:apiTokenRevokeCancel')}
                </Button>
                <Button
                  buttonStyle='primary'
                  disabled={revokePending}
                  onClick={revoke}
                  type='button'
                >
                  {revokePending
                    ? tAccessSuite(t, 'accessSuite:rbac:apiTokenRevoking')
                    : tAccessSuite(t, 'accessSuite:rbac:apiTokenRevokeConfirm')}
                </Button>
              </div>
            </div>
          </Modal>
        </>
      ) : null}
      {error ? <p role='alert'>{error}</p> : null}
      {!id ? (
        <Modal closeOnBlur={false} onClose={() => setToken('')} slug={modalSlug}>
          <div className='modal__content'>
            <h2>{tAccessSuite(t, 'accessSuite:rbac:apiTokenCreatedHeading')}</h2>
            <p>{tAccessSuite(t, 'accessSuite:rbac:apiTokenCreatedWarning')}</p>
            <label htmlFor='access-suite-api-token-secret'>
              {tAccessSuite(t, 'accessSuite:rbac:apiTokenValueLabel')}
            </label>
            <textarea
              autoComplete='off'
              autoFocus
              data-private
              id='access-suite-api-token-secret'
              readOnly
              rows={3}
              spellCheck={false}
              value={token}
            />
            {copyError ? (
              <p role='status'>{tAccessSuite(t, 'accessSuite:rbac:apiTokenCopyFailed')}</p>
            ) : null}
            <div className='modal__controls'>
              <Button onClick={copy} type='button'>
                {tAccessSuite(t, 'accessSuite:rbac:apiTokenCopy')}
              </Button>
              <Button buttonStyle='primary' onClick={continueToDocument} type='button'>
                {tAccessSuite(t, 'accessSuite:rbac:apiTokenContinue')}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  )
}
