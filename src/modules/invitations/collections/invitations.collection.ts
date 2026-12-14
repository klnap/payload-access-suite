import { type CollectionConfig, Forbidden } from 'payload'
import { lockListColumns, withOwnedTimestamps } from '../../../payload/collections/list-columns'
import { i18n } from '../../../shared/i18n/i18n-label'
import type { TranslationKey } from '../../../shared/i18n/t-access-suite'
import {
  INVITATION_STATUSES,
  type InvitationStatus,
  TERMINAL_REASONS,
} from '../domain/state-machine'
import {
  assertInvitationCeiling,
  isInvitationCeilingError,
  loadInvitationRevoker,
} from '../services/assert-invitation-ceiling'
import { revokeInvitationForRequest } from '../services/expiry/invitation-expire-revoke'

const invitationsCollectionSlug = 'invitations' as const

const INVITATIONS_LIST_COLUMNS = new Set([
  'email',
  'firstName',
  'lastName',
  'status',
  'expiresAt',
  'updatedAt',
])

/** Display labels for stored lifecycle states. `superseded` is shown as Revoked. */
const INVITATION_STATUS_LABEL_KEYS: Record<InvitationStatus, TranslationKey> = {
  pending: 'accessSuite:rbac:invitationStatusPending',
  accepted: 'accessSuite:rbac:invitationStatusAccepted',
  expired: 'accessSuite:rbac:invitationStatusExpired',
  superseded: 'accessSuite:rbac:invitationStatusSuperseded',
}

export function createInvitationsCollection(): CollectionConfig {
  return {
    slug: invitationsCollectionSlug,
    versions: false,
    trash: false,
    disableDuplicate: true,
    labels: {
      singular: i18n('accessSuite:rbac:collectionInvitationSingular'),
      plural: i18n('accessSuite:rbac:collectionInvitationPlural'),
    },
    admin: {
      disableCopyToLocale: true,
      useAsTitle: 'email',
      defaultColumns: ['email', 'firstName', 'lastName', 'status', 'expiresAt', 'updatedAt'],
      group: 'Access',
      components: {
        Description: '@klnap/payload-access-suite/rsc#AccessListTabs',
      },
    },
    access: {
      create: () => false,
      // Lifecycle fields locked in hooks; stock update denied (trash disabled).
      update: ({ req }) => Boolean(req.user),
      delete: ({ req }) => Boolean(req.user),
      read: ({ req }) => Boolean(req.user),
    },
    hooks: {
      beforeDelete: [
        async ({ req, id }) => {
          const doc = (await req.payload.findByID({
            collection: invitationsCollectionSlug,
            id,
            depth: 0,
            overrideAccess: true,
          })) as { status?: string; authorizedRoleIds?: unknown } | null
          if (!req.user?.id) return
          const { getInternalOperation } = await import('../../../payload/context/operation-als')
          if (getInternalOperation()) return
          try {
            if (doc?.status === 'pending') {
              await revokeInvitationForRequest(req, id)
            } else {
              const caller = await loadInvitationRevoker(req)
              await assertInvitationCeiling({
                payload: req.payload,
                caller,
                authorizedRoleIds: doc?.authorizedRoleIds,
              })
            }
          } catch (err) {
            if (isInvitationCeilingError(err)) throw new Forbidden(req.t)
            throw err
          }
        },
      ],
      beforeChange: [
        async ({ data, operation }) => {
          const { getInternalOperation } = await import('../../../payload/context/operation-als')
          const op = getInternalOperation()
          if (
            op?.kind === 'INVITATION_ISSUE' ||
            op?.kind === 'INVITATION_RESEND' ||
            op?.kind === 'INVITATION_REVOKE' ||
            op?.kind === 'INVITATION_EXPIRE' ||
            op?.kind === 'INVITATION_ACCEPT_PROVISION' ||
            op?.kind === 'INVITATION_ROLES_UPDATE' ||
            op?.kind === 'USER_DELETE' ||
            op?.kind === 'USER_PROVISIONING_UPDATE' ||
            op?.kind === 'RECONCILE_REPAIR' ||
            op?.kind === 'BOOTSTRAP'
          ) {
            return data
          }
          if (operation === 'update') {
            throw new Error('Invitation fields are read-only')
          }
          return data
        },
      ],
    },
    fields: lockListColumns(
      withOwnedTimestamps(
        [
          {
            name: 'email',
            type: 'email',
            required: true,
            index: true,
            admin: { readOnly: true },
          },
          {
            name: 'firstName',
            type: 'text',
            label: i18n('accessSuite:rbac:fieldFirstName'),
            admin: { readOnly: true },
          },
          {
            name: 'lastName',
            type: 'text',
            label: i18n('accessSuite:rbac:fieldLastName'),
            admin: { readOnly: true },
          },
          {
            // Application data for the user this invitation will create. Never readable or writable through
            // the API, and never part of the link or token; only the Server API stores it.
            name: 'userData',
            type: 'json',
            admin: {
              hidden: true,
              readOnly: true,
              disableListColumn: true,
              disableListFilter: true,
            },
            access: { read: () => false, create: () => false, update: () => false },
          },
          {
            name: 'inviteLink',
            type: 'text',
            admin: { hidden: true, readOnly: true },
            access: {
              // Token must never be readable via REST — only ephemeral inviteUrl on issue/resend.
              create: () => false,
              update: () => false,
            },
            // Defense in depth: never return query or fragment data from stored invitation URLs.
            hooks: {
              afterRead: [
                ({ value }) => {
                  if (typeof value !== 'string') return value
                  try {
                    const url = new URL(value)
                    url.search = ''
                    url.hash = ''
                    return url.toString()
                  } catch {
                    return value.replace(/[?#].*$/, '')
                  }
                },
              ],
            },
          },
          {
            name: 'status',
            type: 'select',
            required: true,
            // Stored values stay the lifecycle states; only the displayed label is translated.
            options: INVITATION_STATUSES.map((value) => ({
              label: i18n(INVITATION_STATUS_LABEL_KEYS[value]),
              value,
            })),
            defaultValue: 'pending',
            index: true,
            admin: {
              position: 'sidebar',
              readOnly: true,
            },
          },
          {
            name: 'expiresAt',
            type: 'date',
            required: true,
            index: true,
            admin: {
              position: 'sidebar',
              readOnly: true,
              date: { pickerAppearance: 'dayAndTime' },
              components: {
                Field: '@klnap/payload-access-suite/client#InvitationExpiresAtField',
              },
            },
          },
          {
            name: 'roleOptions',
            type: 'json',
            virtual: true,
            admin: { hidden: true, readOnly: true },
            hooks: {
              afterRead: [
                async ({ data, req }) => {
                  const ids = Array.isArray(data?.authorizedRoleIds)
                    ? data.authorizedRoleIds.map(String).filter(Boolean)
                    : []
                  if (ids.length === 0) return []
                  try {
                    const found = await req.payload.find({
                      collection: 'roles',
                      where: { id: { in: ids } },
                      limit: ids.length,
                      depth: 0,
                      overrideAccess: true,
                    })
                    const nameById = new Map(
                      (found.docs as Array<{ id?: string; name?: string }>).map((r) => [
                        String(r.id),
                        String(r.name ?? r.id),
                      ])
                    )
                    return ids.map((id) => ({
                      value: id,
                      label: nameById.get(id) ?? id,
                    }))
                  } catch {
                    return ids.map((id) => ({ value: id, label: id }))
                  }
                },
              ],
            },
          },
          {
            name: 'rolesDisplay',
            type: 'ui',
            admin: {
              components: {
                Field: '@klnap/payload-access-suite/client#InvitationRolesField',
              },
            },
          },
          {
            name: 'renewInvite',
            type: 'ui',
            admin: {
              position: 'sidebar',
              condition: (_data, siblingData) =>
                ['pending', 'expired'].includes(String(siblingData?.status ?? '')),
              components: {
                Field: '@klnap/payload-access-suite/client#InvitationRenewField',
              },
            },
          },
          // Persistence fields — hidden from document UI.
          {
            name: 'userId',
            type: 'text',
            required: false,
            index: true,
            admin: { hidden: true, readOnly: true },
          },
          {
            name: 'authorizedRoleIds',
            type: 'json',
            required: true,
            admin: { hidden: true, readOnly: true },
          },
          {
            name: 'version',
            type: 'number',
            required: true,
            defaultValue: 1,
            admin: { hidden: true, readOnly: true },
          },
          {
            name: 'activeUserId',
            type: 'text',
            required: false,
            index: true,
            admin: { hidden: true, readOnly: true },
          },
          {
            name: 'terminalReason',
            type: 'select',
            options: TERMINAL_REASONS.map((r) => ({ label: r, value: r })),
            admin: { hidden: true, readOnly: true },
          },
        ],
        { trash: false }
      ),
      INVITATIONS_LIST_COLUMNS
    ),
    timestamps: true,
  }
}
