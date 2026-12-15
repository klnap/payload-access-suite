import type { CollectionConfig } from 'payload'
import type { RbacMatrixCategory, RbacResourceOptions } from '../../../core/rbac/matrix-categories'
import { buildMatrixFieldCustom } from '../../../core/rbac/matrix-config'
import type { PermissionCatalog } from '../../../core/rbac/permission-catalog'
import { API_TOKENS_COLLECTION_SLUG } from '../../../core/rbac/principals'
import type { NormalizedRbacRegisterItem } from '../../../core/rbac/register-model'
import { lockListColumns, withOwnedTimestamps } from '../../../payload/collections/list-columns'
import { i18n } from '../../../shared/i18n/i18n-label'
import { createIssueApiTokenEndpoint } from '../endpoints/issue-api-token'
import { createApiTokenHooks } from '../hooks/api-token-hooks'

type CreateApiTokensCollectionArgs = {
  secret: string
  usersSlug: string
  catalog: PermissionCatalog
  register: NormalizedRbacRegisterItem[]
  categories?: RbacMatrixCategory[]
  resourceOverrides?: Record<string, RbacResourceOptions>
  excludedCollections: ReadonlySet<string>
}

export function createApiTokensCollection(args: CreateApiTokensCollectionArgs): CollectionConfig {
  const excludedCollections = new Set([...args.excludedCollections, API_TOKENS_COLLECTION_SLUG])
  const { catalog } = args
  return {
    slug: API_TOKENS_COLLECTION_SLUG,
    disableDuplicate: true,
    access: {
      // Shows Create New for active humans. Direct writes are still refused in beforeChange;
      // the create view issues through the secure endpoint, which sets accessSuiteApiTokenIssue.
      // Only the issuance endpoint creates tokens. Native Create New stays hidden; the drawer submits through /issue.
      create: ({ req }) => req.context.accessSuiteApiTokenIssue === true,
      // A bulk update (no id) reads its rows before the per-token lock in `createApiTokenHooks` and would write stale snapshots back,
      // clearing a revocation that committed in between. Tokens are changed one at a time, under that lock.
      update: ({ id }) => id != null,
    },
    endpoints: [createIssueApiTokenEndpoint(args.usersSlug)],
    labels: {
      singular: i18n('accessSuite:rbac:collectionApiTokenSingular'),
      plural: i18n('accessSuite:rbac:collectionApiTokenPlural'),
    },
    admin: {
      disableCopyToLocale: true,
      group: 'Access',
      useAsTitle: 'name',
      listSearchableFields: ['name'],
      defaultColumns: ['name', 'status', 'lastUsedAt', 'expiresAt'],
      components: {
        Description: '@klnap/payload-access-suite/client#ApiTokenCreateAction',
        edit: {
          SaveButton: '@klnap/payload-access-suite/client#ApiTokenSaveButton',
        },
      },
    },
    hooks: createApiTokenHooks({ secret: args.secret, usersSlug: args.usersSlug, catalog }),
    fields: lockListColumns(
      withOwnedTimestamps([
        {
          type: 'row',
          fields: [
            { name: 'name', type: 'text', required: true, admin: { width: '70%' } },
            {
              name: 'expiresAt',
              type: 'date',
              label: i18n('accessSuite:rbac:apiTokenFieldExpiration'),
              admin: { width: '30%', readOnly: true, date: { pickerAppearance: 'dayAndTime' } },
            },
          ],
        },
        {
          name: 'description',
          type: 'textarea',
          label: i18n('accessSuite:rbac:apiTokenFieldDescription'),
          admin: { width: '100%', rows: 3 },
        },
        {
          type: 'row',
          fields: [
            {
              name: 'status',
              type: 'text',
              label: i18n('accessSuite:rbac:apiTokenFieldStatus'),
              virtual: true,
              admin: { width: '25%', readOnly: true },
              access: { create: () => false, update: () => false },
            },
            {
              name: 'lastUsedAt',
              type: 'date',
              label: i18n('accessSuite:rbac:apiTokenFieldLastUsed'),
              admin: { width: '40%', readOnly: true, date: { pickerAppearance: 'dayAndTime' } },
              access: { create: () => false, update: () => false },
            },
            {
              name: 'createdByLabel',
              type: 'text',
              label: i18n('accessSuite:rbac:fieldCreatedBy'),
              admin: { width: '35%', readOnly: true },
              access: { update: () => false },
            },
          ],
        },
        {
          name: 'revokedAt',
          type: 'date',
          label: i18n('accessSuite:rbac:apiTokenFieldRevokedAt'),
          admin: {
            date: { pickerAppearance: 'dayAndTime' },
            readOnly: true,
            condition: (data) => data?.revokedAt != null,
          },
          access: { create: () => false, update: () => false },
        },
        {
          name: 'revokedByLabel',
          type: 'text',
          label: i18n('accessSuite:rbac:apiTokenFieldRevokedBy'),
          admin: {
            readOnly: true,
            condition: (data) => data?.revokedAt != null,
          },
          access: { create: () => false, update: () => false },
        },
        {
          name: 'permissions',
          type: 'json',
          label: i18n('accessSuite:rbac:apiTokenFieldAccess'),
          required: true,
          defaultValue: { collections: {}, globals: {}, register: {} },
          admin: {
            components: { Field: '@klnap/payload-access-suite/client#ApiTokenPermissionsField' },
            custom: {
              ...buildMatrixFieldCustom({
                register: args.register,
                categories: args.categories,
                resourceOverrides: args.resourceOverrides,
                excludedResources: [...excludedCollections],
              }),
              // Creation can hide these resources while edits can still remove legacy grants.
              rbacTokenCreationExclusions: {
                collections: [...catalog.values()]
                  .filter(
                    (resource) => resource.kind === 'collection' && resource.machine === 'unsafe'
                  )
                  .map(({ id }) => id),
                globals: [...catalog.values()]
                  .filter((resource) => resource.kind === 'global' && resource.machine === 'unsafe')
                  .map(({ id }) => id),
              },
            },
          },
        },
        {
          name: 'tokenDigest',
          type: 'text',
          unique: true,
          index: true,
          admin: { hidden: true, readOnly: true },
          access: { read: () => false, create: () => false, update: () => false },
        },
        {
          name: 'createdBy',
          type: 'text',
          admin: { hidden: true, readOnly: true },
          access: { update: () => false },
        },
        {
          name: 'revoke',
          type: 'checkbox',
          admin: { hidden: true },
          access: { read: () => false, create: () => false },
        },
      ]),
      new Set(['name', 'status', 'expiresAt', 'createdByLabel', 'createdAt', 'lastUsedAt'])
    ),
    timestamps: true,
    disableBulkDelete: true,
  }
}
