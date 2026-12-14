'use client'

import { useConfig } from '@payloadcms/ui'
import { usePathname } from 'next/navigation'
import { formatAdminURL } from 'payload/shared'

import { InviteDrawer, type InviteRoleOption } from '../drawer/invite-drawer'

type Props = {
  roleOptions: InviteRoleOption[]
  profileFieldNames: string[]
}

/** Native invite action on the Invitations list; collection navigation stays Payload-native. */
export function AccessListTabsClient({ roleOptions, profileFieldNames }: Props) {
  const pathname = usePathname()
  const { config } = useConfig()
  const adminRoute = config?.routes?.admin ?? '/admin'
  const invitationList = formatAdminURL({ adminRoute, path: '/collections/invitations' })

  if (pathname !== invitationList) return null

  return (
    <div className='access-list'>
      <div className='list-header__title-actions access-list__invite-slot'>
        <InviteDrawer profileFieldNames={profileFieldNames} roleOptions={roleOptions} />
      </div>
    </div>
  )
}
