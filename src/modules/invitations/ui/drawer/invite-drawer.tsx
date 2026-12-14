'use client'

import {
  Button,
  Drawer,
  FieldError,
  FieldLabel,
  ReactSelect,
  TextInput,
  toast,
  useConfig,
  useDrawerSlug,
  useModal,
} from '@payloadcms/ui'
import { useRouter } from 'next/navigation'
import { formatAdminURL } from 'payload/shared'
import { type ChangeEvent, startTransition, useRef, useState } from 'react'
import { HttpJsonError, postJson } from '../../../../shared/http/json-fetch'
import { tAccessSuite } from '../../../../shared/i18n/t-access-suite'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { API_PATH } from '../../../../shared/paths/api-paths'
import { LIST_HEADER_PILL_ACTION_CLASS } from '../../../../shared/ui/list-header-actions'
import { INVITE_API_ERROR } from '../../http/invite-api-errors'
import { InviteProfileFields, type InviteProfileHandle } from './invite-profile-fields'

export type InviteRoleOption = { label: string; value: string }

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type InviteFormErrors = { email?: string; firstName?: string; lastName?: string; roles?: string }

function inviteErrorMessage(
  t: ReturnType<typeof useAccessSuiteTranslation>['t'],
  err: unknown
): string {
  if (err instanceof HttpJsonError) {
    switch (err.code) {
      case INVITE_API_ERROR.LIVE_INVITATION_EXISTS:
        return tAccessSuite(t, 'accessSuite:rbac:inviteLiveInvitationExists')
      case INVITE_API_ERROR.EXPIRED_INVITATION_EXISTS:
        return tAccessSuite(t, 'accessSuite:rbac:inviteExpiredInvitationExists')
      case INVITE_API_ERROR.EMAIL_ALREADY_PROVISIONED:
        return tAccessSuite(t, 'accessSuite:rbac:inviteEmailAlreadyProvisioned')
      default:
        break
    }
    if (err.message.includes('live invitation')) {
      return tAccessSuite(t, 'accessSuite:rbac:inviteLiveInvitationExists')
    }
    if (err.message.includes('already provisioned')) {
      return tAccessSuite(t, 'accessSuite:rbac:inviteEmailAlreadyProvisioned')
    }
  }
  return tAccessSuite(t, 'accessSuite:rbac:inviteFailed')
}

/** Conflicts about the email belong next to the Email field; everything else is a notification. */
function isEmailConflict(err: unknown): boolean {
  return (
    err instanceof HttpJsonError &&
    (err.code === INVITE_API_ERROR.LIVE_INVITATION_EXISTS ||
      err.code === INVITE_API_ERROR.EXPIRED_INVITATION_EXISTS ||
      err.code === INVITE_API_ERROR.EMAIL_ALREADY_PROVISIONED ||
      err.message.includes('live invitation') ||
      err.message.includes('already provisioned'))
  )
}

/**
 * Native Payload Drawer — creates invitation via `/api/access-suite/invitations/invite`.
 * Role options come from the server and are limited to roles the caller may assign.
 * The drawer closes and the list refreshes only after the server confirms the invitation.
 */
export function InviteDrawer({
  roleOptions,
  profileFieldNames,
}: {
  roleOptions: InviteRoleOption[]
  profileFieldNames: string[]
}) {
  const router = useRouter()
  const { config } = useConfig()
  const { t } = useAccessSuiteTranslation()
  const adminRoute = config.routes.admin || '/'
  const drawerSlug = useDrawerSlug('access-invite')
  const { openModal, closeModal } = useModal()
  const [email, setEmail] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [roleIds, setRoleIds] = useState<string[]>([])
  const [errors, setErrors] = useState<InviteFormErrors>({})
  const [pending, setPending] = useState(false)
  const profile = useRef<InviteProfileHandle | null>(null)
  const canAssignRoles = roleOptions.length > 0

  const validate = (): InviteFormErrors => {
    const next: InviteFormErrors = {}
    if (!email.trim()) next.email = tAccessSuite(t, 'accessSuite:rbac:inviteFieldRequired')
    else if (!EMAIL_PATTERN.test(email.trim()))
      next.email = tAccessSuite(t, 'accessSuite:rbac:inviteEmailInvalid')
    if (!firstName.trim()) next.firstName = tAccessSuite(t, 'accessSuite:rbac:inviteFieldRequired')
    if (!lastName.trim()) next.lastName = tAccessSuite(t, 'accessSuite:rbac:inviteFieldRequired')
    if (roleIds.length === 0) next.roles = tAccessSuite(t, 'accessSuite:rbac:inviteFieldRequired')
    return next
  }

  const submit = async () => {
    if (pending) return
    const found = validate()
    setErrors(found)
    // The host's own fields are validated by Payload's form; invalid ones show their errors in place.
    const data = profile.current ? await profile.current.collect() : {}
    if (Object.keys(found).length > 0 || data === null) return
    setPending(true)
    try {
      const body = await postJson<{
        invitationId?: string
        inviteUrl?: string
        emailSent?: boolean
      }>(API_PATH.invitations.invite, {
        email: email.trim(),
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        roleIds,
        ...(data && Object.keys(data).length > 0 ? { data } : {}),
      })
      // The invitation exists now. Report the real outcome, not the request.
      if (body.emailSent === false) {
        toast.error(tAccessSuite(t, 'accessSuite:rbac:inviteCreatedEmailFailed'))
      } else {
        toast.success(tAccessSuite(t, 'accessSuite:rbac:inviteSentSuccess'))
      }
      if (body.inviteUrl && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(body.inviteUrl).catch(() => {})
      }
      closeModal(drawerSlug)
      setEmail('')
      setFirstName('')
      setLastName('')
      setRoleIds([])
      setErrors({})
      startTransition(() => {
        const path = body.invitationId
          ? (`/collections/invitations/${body.invitationId}` as const)
          : ('/collections/invitations' as const)
        router.push(formatAdminURL({ adminRoute: adminRoute as `/${string}`, path }))
        router.refresh()
      })
    } catch (err) {
      // Failed requests keep the entered values so the administrator can correct and retry.
      if (isEmailConflict(err)) {
        setErrors({ email: inviteErrorMessage(t, err) })
      } else {
        toast.error(inviteErrorMessage(t, err))
      }
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <Button
        aria-label={tAccessSuite(t, 'accessSuite:rbac:inviteDrawerTitle')}
        buttonStyle='pill'
        className={LIST_HEADER_PILL_ACTION_CLASS}
        onClick={() => openModal(drawerSlug)}
        size='small'
      >
        {tAccessSuite(t, 'accessSuite:rbac:invitePillLabel')}
      </Button>
      <Drawer
        className='access-invite-drawer'
        slug={drawerSlug}
        title={tAccessSuite(t, 'accessSuite:rbac:inviteDrawerTitle')}
      >
        <div className='flex w-full flex-col gap-6'>
          <p className='m-0 mb-1 mt-3 text-base leading-5 text-[var(--theme-elevation-600)]'>
            {tAccessSuite(t, 'accessSuite:rbac:inviteDrawerDescription')}
          </p>
          <div>
            <FieldLabel
              label={tAccessSuite(t, 'accessSuite:rbac:inviteFieldEmail')}
              path='invite-email'
              required
            />
            <TextInput
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                setEmail(e.target.value)
                if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }))
              }}
              path='invite-email'
              required
              showError={Boolean(errors.email)}
              value={email}
            />
            <FieldError
              message={errors.email}
              path='invite-email'
              showError={Boolean(errors.email)}
            />
          </div>
          <div className='flex flex-col gap-[var(--spacing-field,1.5rem)] sm:flex-row'>
            <div className='min-w-0 flex-1'>
              <FieldLabel
                label={tAccessSuite(t, 'accessSuite:rbac:inviteFieldFirstName')}
                path='invite-firstName'
                required
              />
              <TextInput
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  setFirstName(e.target.value)
                  if (errors.firstName) setErrors((prev) => ({ ...prev, firstName: undefined }))
                }}
                path='invite-firstName'
                required
                showError={Boolean(errors.firstName)}
                value={firstName}
              />
              <FieldError
                message={errors.firstName}
                path='invite-firstName'
                showError={Boolean(errors.firstName)}
              />
            </div>
            <div className='min-w-0 flex-1'>
              <FieldLabel
                label={tAccessSuite(t, 'accessSuite:rbac:inviteFieldLastName')}
                path='invite-lastName'
                required
              />
              <TextInput
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  setLastName(e.target.value)
                  if (errors.lastName) setErrors((prev) => ({ ...prev, lastName: undefined }))
                }}
                path='invite-lastName'
                required
                showError={Boolean(errors.lastName)}
                value={lastName}
              />
              <FieldError
                message={errors.lastName}
                path='invite-lastName'
                showError={Boolean(errors.lastName)}
              />
            </div>
          </div>
          <InviteProfileFields handleRef={profile} names={profileFieldNames} />
          <div>
            <FieldLabel
              htmlFor='invite-roles'
              label={tAccessSuite(t, 'accessSuite:rbac:inviteFieldRole')}
              required
            />
            <ReactSelect
              inputId='invite-roles'
              isClearable
              isMulti
              noOptionsMessage={() => tAccessSuite(t, 'accessSuite:rbac:inviteNoRolesAvailable')}
              onChange={(opt) => {
                const selected = Array.isArray(opt) ? opt : opt ? [opt] : []
                setRoleIds(selected.map((o) => String(o.value)))
                if (errors.roles) setErrors((prev) => ({ ...prev, roles: undefined }))
              }}
              options={roleOptions}
              placeholder={tAccessSuite(t, 'accessSuite:rbac:inviteSelectRole')}
              value={roleOptions.filter((o) => roleIds.includes(o.value))}
            />
            <FieldError
              message={errors.roles}
              path='invite-roles'
              showError={Boolean(errors.roles)}
            />
          </div>
          <div>
            <Button
              buttonStyle='primary'
              className='mt-2'
              disabled={pending || !canAssignRoles}
              onClick={() => void submit()}
            >
              {pending
                ? tAccessSuite(t, 'accessSuite:rbac:inviteSending')
                : tAccessSuite(t, 'accessSuite:rbac:inviteSend')}
            </Button>
          </div>
        </div>
      </Drawer>
    </>
  )
}
