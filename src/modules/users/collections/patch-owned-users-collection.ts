import type { Block, CollectionConfig, Payload } from 'payload'
import type { BetterAuthInstance } from '../../../better-auth/auth-users'
import { createBetterAuthStrategy } from '../../../better-auth/strategy'
import { mergeOwnedCollectionEditViews } from '../../../payload/collections/owned-collection-edit-views'
import { i18n } from '../../../shared/i18n/i18n-label'
import { createApiTokenAuthStrategy } from '../../api-tokens/index'
import type { LoginFlags } from '../../auth/index'
import { applyRbacFieldAccess } from '../../rbac/index'
import { usersAccess } from './patch/access'
import { composeUserFields } from './patch/compose-fields'
import { guardCollectionAfterHooks } from './patch/dry-run'
import {
  afterChangeHooks,
  afterLogoutHooks,
  afterMeHooks,
  beforeDeleteHooks,
  meHooks,
} from './patch/hooks'
import { beforeChangeHooks } from './patch/hooks-before-change'
import { userLifecycleLockHook } from './patch/lifecycle-guard'

export type PatchOwnedUsersContext = {
  blocks?: ReadonlyMap<string, Block>
  usersSlug: string
  loginFlags: LoginFlags
  getAuth: (payload: Payload) => BetterAuthInstance
  apiTokenSecret?: string
  revokeAllSessions?: (payload: Payload, userId: string) => Promise<void>
  supersedeInvitations?: (payload: Payload, userId: string) => Promise<void>
}

export function patchOwnedUsersCollection(
  base: CollectionConfig,
  options: PatchOwnedUsersContext
): CollectionConfig {
  const usersSlug = options.usersSlug
  const users = { ...base }
  users.versions = false
  users.trash = false
  // Bulk DELETE /api/users would skip per-doc ceiling; Payload disables the API when set.
  // Do NOT return false from access.delete when id is missing — that hides Delete in admin UI
  // (getAccessResults probes without id).
  users.disableBulkDelete = true
  // Users are created only through the invitation flow; Duplicate would clone a user document.
  users.disableDuplicate = true
  users.auth = {
    ...(typeof users.auth === 'object' ? users.auth : undefined),
    disableLocalStrategy: true,
    useSessions: false,
    useAPIKey: false,
    verify: false,
    loginWithUsername: false,
    removeTokenFromResponses: true,
    strategies: [
      ...(options.apiTokenSecret ? [createApiTokenAuthStrategy(options.apiTokenSecret)] : []),
      createBetterAuthStrategy({ getAuth: options.getAuth }),
    ],
  }

  const fields = composeUserFields(users.fields ?? [], usersSlug, Boolean(users.trash))
  users.fields =
    applyRbacFieldAccess({
      fields,
      blocks: options.blocks,
      kind: 'collections',
      slug: usersSlug,
      usersSlug,
      packageOwned: true,
    }) ?? fields

  users.labels = {
    singular: i18n('accessSuite:rbac:collectionUserSingular'),
    plural: i18n('accessSuite:rbac:collectionUserPlural'),
  }
  users.admin = mergeOwnedCollectionEditViews({
    ...(users.admin ?? {}),
    disableCopyToLocale: true,
    components: {
      ...(users.admin?.components ?? {}),
      edit: {
        SaveButton: '@klnap/payload-access-suite/client#UserRolesSaveButton',
        ...users.admin?.components?.edit,
      },
      views: {
        ...(users.admin?.components?.views ?? {}),
        list: {
          ...(users.admin?.components?.views?.list ?? {}),
          Component:
            users.admin?.components?.views?.list?.Component ??
            '@klnap/payload-access-suite/client#RoleUsersDrawerListView',
        },
      },
    },
    useAsTitle: 'email',
    group: 'Access',
    defaultColumns: [
      'email',
      'firstName',
      'lastName',
      'avatar',
      'isActive',
      'roleLabels',
      'updatedAt',
    ],
  })

  const hostHooks = guardCollectionAfterHooks(users.hooks)
  users.hooks = {
    ...(hostHooks ?? {}),
    beforeOperation: [...(hostHooks?.beforeOperation ?? []), userLifecycleLockHook()],
    me: meHooks(hostHooks?.me),
    afterMe: afterMeHooks(hostHooks?.afterMe),
    afterLogout: afterLogoutHooks(
      hostHooks?.afterLogout,
      options.getAuth,
      options.revokeAllSessions
    ),
    beforeChange: beforeChangeHooks(hostHooks?.beforeChange, usersSlug),
    afterChange: afterChangeHooks(hostHooks?.afterChange, options.revokeAllSessions),
    beforeDelete: beforeDeleteHooks(
      hostHooks?.beforeDelete,
      usersSlug,
      options.supersedeInvitations
    ),
  }
  users.access = usersAccess(users.access, usersSlug)
  return users
}
