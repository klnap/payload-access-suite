'use client'

import {
  Button,
  DatePicker,
  Drawer,
  FieldLabel,
  Gutter,
  TextareaInput,
  TextInput,
  toast,
  useConfig,
  useDrawerSlug,
  useModal,
  useTranslation,
} from '@payloadcms/ui'
import { usePathname, useRouter } from 'next/navigation'
import { formatAdminURL } from 'payload/shared'
import { type ChangeEvent, useEffect, useState } from 'react'
import type { PermissionsValue } from '../../../../core/permissions/shape'
import { matrixCustomFromFields, readMatrixProps } from '../../../../core/rbac/matrix-config'
import { tAccessSuite } from '../../../../shared/i18n/t-access-suite'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { invalidAttributes } from '../../../../shared/ui/form-validation'
import { LIST_HEADER_PILL_ACTION_CLASS } from '../../../../shared/ui/list-header-actions'
import { PermissionsMatrix, PermissionsValueProvider } from '../../../rbac/ui/index'
import { TokenDisclosure } from '../components/token-disclosure'
import { requestApiTokenIssue } from '../issue-api-token-request'
import { useCanIssue } from '../use-can-issue'

const API_TOKENS_SLUG = 'api-tokens'
const EMPTY_PERMISSIONS: PermissionsValue = { collections: {}, globals: {}, register: {} }

type IssuedToken = { token: string; id: string }

/**
 * List header action for API tokens: opens the creation drawer. Submits through the existing
 * issuance endpoint, then shows the one-time secret inside the same drawer.
 */
export function ApiTokenCreateAction() {
  const { config } = useConfig()
  const pathname = usePathname()
  const canIssue = useCanIssue()
  const listPath = formatAdminURL({
    adminRoute: config.routes.admin,
    path: `/collections/${API_TOKENS_SLUG}`,
  })
  if (!canIssue || pathname !== listPath) return null

  return (
    <div className='list-header__title-actions'>
      <ApiTokenCreateDrawer />
    </div>
  )
}

function ApiTokenCreateDrawer() {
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
  const [invalid, setInvalid] = useState<'name' | 'expiresAt'>()
  const [pending, setPending] = useState(false)
  const [issued, setIssued] = useState<IssuedToken | null>(null)

  // Closing the drawer by any route (X, Escape) drops the transient secret and the form values.
  useEffect(() => {
    if (!drawerOpen) {
      setIssued(null)
      setName('')
      setExpiresAt('')
      setDescription('')
      setPermissions(EMPTY_PERMISSIONS)
      setInvalid(undefined)
    }
  }, [drawerOpen])

  const collection = config.collections.find((c) => c.slug === API_TOKENS_SLUG)
  // The matrix data lives on the `permissions` field, the same source Roles reads; the collection has none.
  const matrixCustom = matrixCustomFromFields(collection?.fields)
  const matrix = readMatrixProps(matrixCustom)
  const creationExclusions = matrixCustom?.rbacTokenCreationExclusions

  const leave = (navigateTo?: string) => {
    setIssued(null)
    closeModal(drawerSlug)
    if (navigateTo) router.push(navigateTo)
  }

  const submit = async () => {
    if (pending) return
    if (!name.trim()) {
      document.querySelector<HTMLInputElement>('input[name="access-suite-api-token-name"]')?.focus()
      toast.error(t('accessSuite:rbac:inviteFieldRequired'))
      setInvalid('name')
      return
    }
    if (expiresAt && Date.parse(expiresAt) <= Date.now()) {
      toast.error(t('accessSuite:rbac:apiTokenFuture'))
      setInvalid('expiresAt')
      document.getElementById('access-suite-api-token-expiry')?.focus()
      return
    }
    setInvalid(undefined)
    setPending(true)
    try {
      const result = await requestApiTokenIssue(config.routes.api, {
        name: name.trim(),
        expiresAt: expiresAt || null,
        description: description.trim() || null,
        permissions,
      })
      toast.success(t('accessSuite:rbac:apiTokenCreatedHeading'))
      setIssued({ token: result.token, id: String(result.id) })
    } catch {
      toast.error(tAccessSuite(t, 'accessSuite:rbac:apiTokenSaveFailed'))
    } finally {
      setPending(false)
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
        gutter={false}
        className='access-suite-api-token-drawer'
        slug={drawerSlug}
        title={
          issued
            ? tAccessSuite(t, 'accessSuite:rbac:apiTokenCreatedHeading')
            : tAccessSuite(t, 'accessSuite:rbac:apiTokenCreateSubmit')
        }
      >
        {issued ? (
          <Gutter>
            <TokenDisclosure token={issued.token} onDone={done} />
          </Gutter>
        ) : (
          <>
            <Gutter className='access-token-form-body flex w-full flex-col gap-6'>
              <p className='m-0 text-base text-[var(--theme-elevation-600)]'>
                {tAccessSuite(t, 'accessSuite:rbac:apiTokenCreateDescription')}
              </p>
              <div className='grid w-full grid-cols-1 gap-4 md:grid-cols-[minmax(0,7fr)_minmax(15rem,3fr)]'>
                <div>
                  <FieldLabel
                    label={tAccessSuite(t, 'accessSuite:rbac:apiTokenNameLabel')}
                    path='access-suite-api-token-name'
                    required
                  />
                  <TextInput
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      setName(e.target.value)
                      if (invalid === 'name') setInvalid(undefined)
                    }}
                    path='access-suite-api-token-name'
                    readOnly={pending}
                    required
                    htmlAttributes={invalidAttributes(invalid === 'name')}
                    showError={invalid === 'name'}
                    value={name}
                  />
                </div>
                <div>
                  <FieldLabel
                    htmlFor='access-suite-api-token-expiry'
                    label={tAccessSuite(t, 'accessSuite:rbac:apiTokenFieldExpiration')}
                  />
                  <DatePicker
                    onChange={(date) => {
                      setExpiresAt(date?.toISOString() ?? '')
                      if (invalid === 'expiresAt') setInvalid(undefined)
                    }}
                    overrides={{
                      ariaInvalid: invalid === 'expiresAt' ? 'true' : undefined,
                      id: 'access-suite-api-token-expiry',
                    }}
                    pickerAppearance='dayAndTime'
                    readOnly={pending}
                    value={expiresAt || undefined}
                  />
                </div>
              </div>
              <TextareaInput
                label={tAccessSuite(t, 'accessSuite:rbac:apiTokenFieldDescription')}
                onChange={(e) => setDescription(e.target.value)}
                path='access-suite-api-token-description'
                readOnly={pending}
                rows={3}
                value={description}
              />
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
            </Gutter>
            <Gutter className='access-token-form-footer'>
              <Button
                disabled={pending}
                buttonStyle='secondary'
                onClick={() => leave()}
                margin={false}
                size='medium'
                type='button'
              >
                {i18n.t('general:cancel')}
              </Button>
              <Button
                buttonStyle='primary'
                disabled={pending}
                onClick={() => void submit()}
                margin={false}
                size='medium'
                type='button'
              >
                {pending
                  ? tAccessSuite(t, 'accessSuite:rbac:apiTokenCreating')
                  : tAccessSuite(t, 'accessSuite:rbac:apiTokenCreateSubmit')}
              </Button>
            </Gutter>
          </>
        )}
      </Drawer>
    </>
  )
}
