import type { CollectionConfig, Field } from 'payload'
import { APIError } from 'payload'
import { findNonBooleanGrantLeaf } from '../../../core/permissions/grant-leaves'
import {
  isSuperAdminRole,
  SUPER_ADMIN_ROLE_NAME,
  SUPER_ADMIN_SYSTEM_ROLE,
} from '../../../core/rbac/is-super-admin-role'
import type { RbacMatrixCategory, RbacResourceOptions } from '../../../core/rbac/matrix-categories'
import { buildMatrixFieldCustom } from '../../../core/rbac/matrix-config'
import type { NormalizedRbacRegisterItem } from '../../../core/rbac/register-model'
import { lockInRequestTransaction } from '../../../database/postgres/drizzle-access'
import { advisoryLockKey } from '../../../database/postgres/locks'
import { lockListColumns, withOwnedTimestamps } from '../../../payload/collections/list-columns'
import { loadCurrentUserActor } from '../../../payload/context/current-user-actor'
import { isAnonymousRemoteRequest } from '../../../payload/context/is-anonymous-remote-request'
import { getInternalOperation } from '../../../payload/context/operation-als'
import { i18n } from '../../../shared/i18n/i18n-label'
import { pluginCollectionPermission } from '../access/can'
import { invalidateRoleAuthorization } from '../access/ensure-role-docs'
import {
  assertRoleEditable,
  assertRolePermissionsWithinCeiling,
  resolveCallerCeiling,
  roleWithinCallerCeiling,
} from '../domain/ceiling'
import { roleUsersCountAfterRead } from '../hooks/role-users-count-after-read.hook'

/** Grants must be booleans; a truthy string is refused rather than stored as an unchecked grant. */
function assertBooleanPermissionGrants(permissions: unknown): void {
  const path = findNonBooleanGrantLeaf(permissions)
  if (path !== null) {
    throw new APIError(`Role permission at "${path}" must be true or false`, 400)
  }
}

const rolesCollectionSlug = 'roles' as const

const ROLES_LIST_COLUMNS = new Set(['name', 'users', 'createdAt', 'updatedAt'])

const ROLE_IDENTITY_ROW_CLASS = 'access-role-identity-row'

const ROLE_MATRIX_FIELD_CLASS = 'access-role-matrix-field'

/**
 * Permissions matrix: one field holding every category (Resources, Access management, custom).
 * Models and categories ride along as serializable admin custom data.
 */
function permissionMatrixFields(
  register?: NormalizedRbacRegisterItem[],
  categories?: RbacMatrixCategory[],
  resourceOverrides?: Record<string, RbacResourceOptions>,
  excludedResources?: readonly string[]
): Field[] {
  return [
    {
      name: 'permissions',
      type: 'json',
      label: i18n('accessSuite:rbac:fieldPermission'),
      required: true,
      defaultValue: {
        collections: {},
        globals: {},
        register: {},
      },
      access: {
        read: ({ doc, req }) => {
          const ceiling = resolveCallerCeiling(req.user as never)
          return (
            isSuperAdminRole(doc) ||
            ceiling === 'super-admin' ||
            Boolean(doc && roleWithinCallerCeiling(doc as never, ceiling))
          )
        },
      },
      admin: {
        className: ROLE_MATRIX_FIELD_CLASS,
        components: {
          Field: '@klnap/payload-access-suite/client#PermissionsCollections',
        },
        custom: buildMatrixFieldCustom({
          register,
          categories,
          resourceOverrides,
          excludedResources,
        }),
      } as Field['admin'],
    } as Field,
  ]
}

/** Role edit — identity, permissions, and a contextual users drawer. */
export function createRolesCollection(
  register?: NormalizedRbacRegisterItem[],
  categories?: RbacMatrixCategory[],
  resourceOverrides?: Record<string, RbacResourceOptions>,
  usersSlug = 'users',
  excludedResources?: readonly string[]
): CollectionConfig {
  return {
    slug: rolesCollectionSlug,
    versions: false,
    labels: {
      singular: i18n('accessSuite:rbac:collectionRoleSingular'),
      plural: i18n('accessSuite:rbac:collectionRolePlural'),
    },
    admin: {
      disableCopyToLocale: true,
      useAsTitle: 'name',
      defaultColumns: ['name', 'users', 'createdAt', 'updatedAt'],
      group: 'Access',
    },
    access: {
      read: ({ req }) => Boolean(req.user),
      create: ({ req, id, data }) => Boolean(req.user) && !(id != null && isSuperAdminRole(data)),
      // No bulk (where=) update: it would read rows before the per-role lock below and could write them back stale.
      update: async ({ req, id }) => {
        if (!req.user || id == null) return false
        const role = await req.payload.findByID({
          collection: 'roles',
          id,
          overrideAccess: true,
          req,
        })
        return !isSuperAdminRole(role)
      },
      delete: () => false,
    },
    fields: lockListColumns(
      withOwnedTimestamps([
        {
          type: 'row',
          admin: {
            className: ROLE_IDENTITY_ROW_CLASS,
          },
          fields: [
            {
              name: 'name',
              type: 'text',
              required: true,
              unique: true,
              index: true,
            },
            {
              name: 'pasSystemRole',
              type: 'text',
              unique: true,
              access: { create: () => false, update: () => false },
              admin: { hidden: true, readOnly: true },
            },
            {
              name: 'users',
              type: 'number',
              label: false,
              virtual: true,
              admin: {
                readOnly: true,
                components: {
                  Cell: '@klnap/payload-access-suite/rsc#RoleUsersCell',
                  Field: '@klnap/payload-access-suite/client#RoleUsersList',
                },
              },
              hooks: {
                afterRead: [roleUsersCountAfterRead],
              },
            },
          ],
        },
        {
          name: 'description',
          type: 'textarea',
          admin: {
            className: 'access-role-description',
          },
        },
        ...permissionMatrixFields(register, categories, resourceOverrides, excludedResources),
      ]),
      ROLES_LIST_COLUMNS
    ),
    timestamps: true,
    hooks: {
      // Before access and before the original document is read: edits of one role are serialized, and user role
      // assignments (which hold the same ROLE_GUARD) see committed grants. The lock lasts until commit.
      beforeOperation: [
        async ({ args, operation, req }) => {
          const duplicateFromID = (args as { duplicateFromID?: string | number }).duplicateFromID
          if (operation === 'create' && duplicateFromID != null) {
            const source = await req.payload.findByID({
              collection: rolesCollectionSlug,
              id: duplicateFromID,
              depth: 0,
              overrideAccess: true,
              req,
            })
            if (isSuperAdminRole(source))
              throw new APIError(req.t('accessSuite:rbac:protectedSystemRole' as never), 403)
          }
          const id = (args as { id?: unknown }).id
          if (operation !== 'update' || id == null || isAnonymousRemoteRequest(req)) return
          await lockInRequestTransaction(
            req,
            advisoryLockKey({ kind: 'ROLE_GUARD', roleId: String(id) }),
            'Role updates require a database transaction'
          )
        },
      ],
      afterChange: [
        ({ req }) => {
          invalidateRoleAuthorization(req)
        },
      ],
      afterDelete: [
        ({ req }) => {
          invalidateRoleAuthorization(req)
        },
      ],
      beforeChange: [
        async ({ data, operation, originalDoc, req }) => {
          const creatingSystemRole =
            operation === 'create' &&
            getInternalOperation()?.kind === 'BOOTSTRAP' &&
            data?.pasSystemRole === SUPER_ADMIN_SYSTEM_ROLE &&
            data?.name === SUPER_ADMIN_ROLE_NAME
          if (creatingSystemRole) return data
          if (
            isSuperAdminRole(originalDoc) ||
            data?.pasSystemRole != null ||
            data?.name?.trim() === SUPER_ADMIN_ROLE_NAME
          ) {
            throw new APIError(req.t('accessSuite:rbac:protectedSystemRole' as never), 403)
          }
          const actor = await loadCurrentUserActor(req, usersSlug)
          if (
            req.user &&
            !pluginCollectionPermission(actor as never, rolesCollectionSlug, operation)
          ) {
            throw new APIError('Cannot manage roles', 403)
          }
          assertBooleanPermissionGrants(data?.permissions)
          try {
            if (operation === 'update' && req.user)
              assertRoleEditable(originalDoc as never, actor as never)
            assertRolePermissionsWithinCeiling(
              data?.permissions as never,
              actor as never,
              operation
            )
          } catch (error) {
            throw new APIError(error instanceof Error ? error.message : 'Forbidden', 403)
          }
          return data
        },
      ],
      beforeDelete: [
        async ({ id, req }) => {
          const doc = await req.payload.findByID({
            collection: 'roles',
            id,
            depth: 0,
            overrideAccess: true,
            req,
          })
          if (isSuperAdminRole(doc))
            throw new APIError(req.t('accessSuite:rbac:protectedSystemRole' as never), 403)
        },
      ],
    },
  }
}
