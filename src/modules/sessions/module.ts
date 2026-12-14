import { adminViewMetaTitleEn } from '../../admin/admin-view-meta-title'
import type { Module } from '../../plugin/module'
import { ACCOUNT_SESSIONS_PATH } from '../../shared/paths/account-paths'
import { createSessionEndpoints } from './endpoints/sessions'

export function createSessionsModule(usersSlug: string): Module {
  return {
    id: 'sessions',
    requires: ['auth', 'users'],
    endpoints: createSessionEndpoints(usersSlug),
    views: {
      sessions: {
        Component: '@klnap/payload-access-suite/rsc#Sessions',
        path: ACCOUNT_SESSIONS_PATH,
        exact: true,
        meta: {
          title: adminViewMetaTitleEn('accessSuite:rbac:accountRouteTitleSessions'),
        },
      },
    },
  }
}
