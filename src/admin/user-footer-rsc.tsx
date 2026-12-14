import { RenderServerComponent } from '@payloadcms/ui/elements/RenderServerComponent'
import type { Payload } from 'payload'
import { formatAdminURL } from 'payload/shared'
import { canUseAdminShell } from '../modules/rbac/access/admin-panel-user'
import type { FooterItem } from './footer/types'
import { resolveFooterMainSlots } from './footer-items'
import { UserFooter, type UserFooterSlot } from './user-footer'

type UserFooterRscProps = {
  /** Config from `accessSuite({ admin: { footer: { items } } })`, delivered via the `afterNav` serverProps. */
  readonly footerItems?: readonly FooterItem[]
  readonly payload: {
    readonly config: Pick<Payload['config'], 'routes'>
    readonly importMap: Payload['importMap']
  }
  readonly permissions: Parameters<typeof canUseAdminShell>[1]
  readonly user: unknown
}

/**
 * Server half of the Admin user menu. Payload resolves configured component references from its
 * generated import map here, before passing the rendered component slot to the client menu.
 */
export function UserFooterRsc({
  footerItems = [],
  payload,
  permissions,
  user,
}: UserFooterRscProps) {
  if (!canUseAdminShell(user, permissions)) return null

  const adminRoute = payload.config.routes.admin
  const slots: UserFooterSlot[] = []

  for (const slot of resolveFooterMainSlots(footerItems)) {
    if (slot.kind === 'builtin') {
      slots.push(slot.id === 'account' ? { kind: 'account' } : { kind: 'theme' })
      continue
    }
    const item = slot.item
    if (item.type === 'link') {
      const external = !item.href.startsWith('/')
      slots.push({
        kind: 'link',
        id: item.id,
        label: item.label,
        icon: item.icon,
        external,
        // Validated at plugin init: internal hrefs start with "/".
        href: external
          ? item.href
          : formatAdminURL({ adminRoute, path: item.href as `/${string}` }),
      })
      continue
    }
    const componentProps = { id: item.id, label: item.label, icon: item.icon }
    const component =
      typeof item.Component === 'string'
        ? item.Component
        : {
            ...item.Component,
            clientProps: { ...item.Component.clientProps, ...componentProps },
            serverProps: { ...item.Component.serverProps, ...componentProps },
          }
    slots.push({
      kind: 'action',
      id: item.id,
      label: item.label,
      icon: item.icon,
      component: RenderServerComponent({
        clientProps: componentProps,
        Component: component,
        importMap: payload.importMap,
        serverProps: componentProps,
      }),
    })
  }

  return <UserFooter slots={slots} />
}
