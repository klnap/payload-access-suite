import { adminViewMetaTitleEn } from '../../admin/admin-view-meta-title'
import type { Module } from '../../plugin/module'
import { createInvitationsCollection } from './collections/invitations.collection'
import { createInvitationEndpoints } from './endpoints/invitations'

export function createInvitationsModule(
  ...args: Parameters<typeof createInvitationEndpoints>
): Module {
  return {
    id: 'invitations',
    requires: ['users', 'auth', 'rbac'],
    collections: [createInvitationsCollection()],
    endpoints: createInvitationEndpoints(...args),
    views: {
      // Public custom view, relative to routes.admin.
      inviteAccept: {
        Component: '@klnap/payload-access-suite/rsc#InviteAccept',
        path: '/invite/accept',
        exact: true,
        meta: { title: adminViewMetaTitleEn('accessSuite:rbac:adminViewTitleInviteAccept') },
      },
    },
  }
}
