import type { ViewDescriptionServerProps } from 'payload'
import { resolveUsersSlugFromPayload } from '../../../../payload/collections/resolve-users-slug'
import { filterRolesWithinCeiling, type RoleLike } from '../../../rbac/index'
import { applicationFieldNames } from '../../../users/index'
import type { InviteRoleOption } from '../drawer/invite-drawer'
import { AccessListTabsClient } from './access-list-tabs-client'

/**
 * Invitation list Description — loads role options for the native invite drawer.
 * Options are capped to roles whose permissions ⊆ the caller's.
 */
export async function AccessListTabs(props: ViewDescriptionServerProps) {
  const { payload, user } = props

  let roleOptions: InviteRoleOption[] = []

  if (user) {
    try {
      const found = await payload.find({
        collection: 'roles',
        depth: 0,
        limit: 100,
        overrideAccess: true,
      })
      roleOptions = filterRolesWithinCeiling(found.docs as RoleLike[], user as never).map((r) => ({
        label: String(r.name?.trim() || r.id),
        value: String(r.id),
      }))
    } catch {
      roleOptions = []
    }
  }

  // The host's own user fields (stored, not managed by Access Suite or Payload), wherever the host placed them.
  const usersSlug = resolveUsersSlugFromPayload(payload)
  const profileFieldNames = applicationFieldNames(
    payload.collections[usersSlug]?.config.fields ?? [],
    usersSlug
  )

  return <AccessListTabsClient profileFieldNames={profileFieldNames} roleOptions={roleOptions} />
}
