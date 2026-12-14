'use client'

import {
  Button,
  Drawer,
  FieldError,
  FieldLabel,
  TextInput,
  toast,
  useConfig,
  useDrawerSlug,
  useModal,
  useTranslation,
} from '@payloadcms/ui'
import { useRouter } from 'next/navigation'
import { formatAdminURL } from 'payload/shared'
import { type ChangeEvent, useEffect, useState } from 'react'
import type { PermissionsValue } from '../../../../core/permissions/shape'
import { matrixCustomFromFields, readMatrixProps } from '../../../../core/rbac/matrix-config'
import { tAccessSuite } from '../../../../shared/i18n/t-access-suite'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { LIST_HEADER_PILL_ACTION_CLASS } from '../../../../shared/ui/list-header-actions'
import { PermissionsMatrix, PermissionsValueProvider } from '../../../rbac/ui/index'
import { requestApiTokenIssue } from '../issue-api-token-request'

const API_TOKENS_SLUG = 'api-tokens'
const EMPTY_PERMISSIONS: PermissionsValue = { collections: {}, globals: {}, register: {} }

type IssuedToken = { token: string; id: string }

/**
 * List header action for API tokens: opens the creation drawer. Submits through the existing
 * issuance endpoint, then shows the one-time secret inside the same drawer.
 */
export function ApiTokenCreateAction() {
  const router = useRouter()
  const { config } = useConfig()
  const { i18n } = useTranslation()
  const { t } = useAccessSuiteTranslation()
  const drawerSlug = useDrawerSlug('access-suite-api-token-create')
  const { closeModal, modalState, openModal } = useModal()
  const drawerOpen = Boolean(modalState[drawerSlug]?.isOpen)
  const [name, setName] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [description, setDescription] = useState('')
  const [permissions, setPermissions] = useState<PermissionsValue>(EMPTY_PERMISSIONS)
  const [errors, setErrors] = useState<{ name?: string }>({})
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [issued, setIssued] = useState<IssuedToken | null>(null)
  const [copyFailed, setCopyFailed] = useState(false)

  // Closing the drawer by any route (X, Escape) drops the transient secret and the form values.
  useEffect(() => {
    if (!drawerOpen) {
      setIssued(null)
      setName('')
      setExpiresAt('')
      setDescription('')
      setPermissions(EMPTY_PERMISSIONS)
      setErrors({})
      setError('')
      setCopyFailed(false)
    }
  }, [drawerOpen])

  const collection = config.collections.find((c) => c.slug === API_TOKENS_SLUG)
  // The matrix data lives on the `permissions` field, the same source Roles reads; the collection has none.
  const matrixCustom = matrixCustomFromFields(collection?.fields)
  const matrix = readMatrixProps(matrixCustom)
  const creationExclusions = matrixCustom?.rbacTokenCreationExclusions

  const resetForm = () => {
    setName('')
    setExpiresAt('')
    setDescription('')
    setPermissions(EMPTY_PERMISSIONS)
    setErrors({})
    setError('')
    setCopyFailed(false)
  }

  // Transient secret is cleared on every exit path.
  const leave = (navigateTo?: string) => {
    setIssued(null)
    resetForm()
    closeModal(drawerSlug)
    if (navigateTo) router.push(navigateTo)
  }

  const submit = async () => {
    if (pending) return
    if (!name.trim()) {
      setErrors({ name: tAccessSuite(t, 'accessSuite:rbac:inviteFieldRequired') })
      return
    }
    setErrors({})
    setError('')
    setPending(true)
    try {
      const result = await requestApiTokenIssue(config.routes.api, {
        name: name.trim(),
        expiresAt: expiresAt || null,
        description: description.trim() || null,
        permissions,
      })
      if (!result.ok) {
        // Keep the entered values so the administrator can correct and retry.
        setError(result.error ?? tAccessSuite(t, 'accessSuite:rbac:apiTokenSaveFailed'))
        return
      }
      setIssued({ token: result.token, id: String(result.id) })
    } catch {
      setError(tAccessSuite(t, 'accessSuite:rbac:apiTokenSaveFailed'))
    } finally {
      setPending(false)
    }
  }

  const copy = async () => {
    if (!issued) return
    try {
      await navigator.clipboard.writeText(issued.token)
      setCopyFailed(false)
      toast.success(tAccessSuite(t, 'accessSuite:rbac:apiTokenCopy'))
    } catch {
      setCopyFailed(true)
      toast.error(tAccessSuite(t, 'accessSuite:rbac:apiTokenCopyFailed'))
    }
  }

  const done = () => {
    if (!issued) return
    const path = `/collections/${API_TOKENS_SLUG}/${issued.id}`
    leave(
      formatAdminURL({
        adminRoute: config.routes.admin as `/${string}`,
        path: path as `/${string}`,
      })
    )
  }

  return (
    <>
      <Button
        buttonStyle='pill'
        className={LIST_HEADER_PILL_ACTION_CLASS}
        onClick={() => openModal(drawerSlug)}
        size='small'
        type='button'
      >
        {tAccessSuite(t, 'accessSuite:rbac:apiTokenCreateSubmit')}
      </Button>
      <Drawer
        className='access-suite-api-token-drawer'
        slug={drawerSlug}
        title={
          issued
            ? tAccessSuite(t, 'accessSuite:rbac:apiTokenCreatedHeading')
            : tAccessSuite(t, 'accessSuite:rbac:apiTokenCreateSubmit')
        }
      >
        {issued ? (
          <div className='flex w-full flex-col gap-6'>
            <p className='m-0 text-base text-[var(--theme-elevation-600)]'>
              {tAccessSuite(t, 'accessSuite:rbac:apiTokenCreatedDescription')}
            </p>
            <div className='rounded-[var(--style-radius-m)] border border-[var(--theme-warning-400)] p-4 text-sm text-[var(--theme-text)]'>
              {tAccessSuite(t, 'accessSuite:rbac:apiTokenSecretWarning')}
            </div>
            <div>
              <FieldLabel
                label={tAccessSuite(t, 'accessSuite:rbac:apiTokenValueLabel')}
                path='access-suite-api-token-value'
              />
              <code className='block w-full select-all break-all rounded-[var(--style-radius-s)] border border-[var(--theme-elevation-150)] bg-[var(--theme-elevation-50)] p-3 font-mono text-sm text-[var(--theme-text)]'>
                {issued.token}
              </code>
              {copyFailed ? (
                <p className='m-0 mt-2 text-sm text-[var(--theme-error-500)]' role='status'>
                  {tAccessSuite(t, 'accessSuite:rbac:apiTokenCopyFailed')}
                </p>
              ) : null}
              <div className='mt-3'>
                <Button
                  buttonStyle='secondary'
                  onClick={() => void copy()}
                  size='medium'
                  type='button'
                >
                  {tAccessSuite(t, 'accessSuite:rbac:apiTokenCopy')}
                </Button>
              </div>
            </div>
            <pre className='m-0 overflow-x-auto font-mono text-sm text-[var(--theme-elevation-600)]'>
              {tAccessSuite(t, 'accessSuite:rbac:apiTokenBearerExample')}
            </pre>
            <div>
              <Button buttonStyle='primary' onClick={done} size='medium' type='button'>
                {tAccessSuite(t, 'accessSuite:rbac:apiTokenDone')}
              </Button>
            </div>
          </div>
        ) : (
          <div className='flex w-full flex-col gap-6'>
            <p className='m-0 text-base text-[var(--theme-elevation-600)]'>
              {tAccessSuite(t, 'accessSuite:rbac:apiTokenCreateDescription')}
            </p>
            <div className='grid w-full grid-cols-[minmax(0,7fr)_minmax(0,3fr)] gap-4'>
              <div>
                <FieldLabel
                  label={tAccessSuite(t, 'accessSuite:rbac:apiTokenNameLabel')}
                  path='access-suite-api-token-name'
                  required
                />
                <TextInput
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    setName(e.target.value)
                    if (errors.name) setErrors({})
                  }}
                  path='access-suite-api-token-name'
                  required
                  showError={Boolean(errors.name)}
                  value={name}
                />
                <FieldError
                  message={errors.name}
                  path='access-suite-api-token-name'
                  showError={Boolean(errors.name)}
                />
              </div>
              <div>
                <FieldLabel
                  htmlFor='access-suite-api-token-expiry'
                  label={tAccessSuite(t, 'accessSuite:rbac:apiTokenFieldExpiration')}
                />
                <input
                  className='w-full rounded-[var(--style-radius-s)] border border-[var(--theme-elevation-150)] bg-[var(--theme-input-bg)] px-3 py-2 text-base text-[var(--theme-text)]'
                  id='access-suite-api-token-expiry'
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setExpiresAt(e.target.value)}
                  type='date'
                  value={expiresAt}
                />
              </div>
            </div>
            <div>
              <FieldLabel
                htmlFor='access-suite-api-token-description'
                label={tAccessSuite(t, 'accessSuite:rbac:apiTokenFieldDescription')}
              />
              <textarea
                className='w-full rounded-[var(--style-radius-s)] border border-[var(--theme-elevation-150)] bg-[var(--theme-input-bg)] p-3 text-base text-[var(--theme-text)]'
                id='access-suite-api-token-description'
                onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setDescription(e.target.value)}
                rows={3}
                value={description}
              />
              <p className='m-0 mt-1 text-sm text-[var(--theme-elevation-500)]'>
                {tAccessSuite(t, 'accessSuite:rbac:apiTokenDescriptionHelp')}
              </p>
            </div>
            <PermissionsValueProvider
              disabled={pending}
              onChange={(next) => setPermissions(next)}
              value={permissions}
            >
              <PermissionsMatrix
                categories={matrix.categories}
                excludedGlobals={creationExclusions?.globals}
                excludedResources={[
                  ...matrix.excludedResources,
                  ...(creationExclusions?.collections ?? []),
                ]}
                items={matrix.items}
                overrides={matrix.overrides}
              />
            </PermissionsValueProvider>
            {error ? (
              <FieldError message={error} path='access-suite-api-token-form' showError />
            ) : null}
            <div className='sticky bottom-0 flex items-center justify-end gap-3 border-t border-[var(--theme-elevation-100)] bg-[var(--theme-bg)] pt-4'>
              <Button buttonStyle='secondary' onClick={() => leave()} size='medium' type='button'>
                {i18n.t('general:cancel')}
              </Button>
              <Button
                buttonStyle='primary'
                disabled={pending}
                onClick={() => void submit()}
                size='medium'
                type='button'
              >
                {pending
                  ? tAccessSuite(t, 'accessSuite:rbac:apiTokenCreating')
                  : tAccessSuite(t, 'accessSuite:rbac:apiTokenCreateSubmit')}
              </Button>
            </div>
          </div>
        )}
      </Drawer>
    </>
  )
}
