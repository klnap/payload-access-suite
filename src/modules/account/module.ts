import { adminViewMetaTitleEn } from '../../admin/admin-view-meta-title'
import type { Module } from '../../plugin/module'
import { ACCOUNT_BASE_PATH } from '../../shared/paths/account-paths'
import { createAccountEndpoints } from './endpoints/account'

export function createAccountModule(): Module {
  return {
    id: 'account',
    requires: ['auth', 'sessions', 'users'],
    endpoints: createAccountEndpoints(),
    views: {
      account: {
        Component: '@klnap/payload-access-suite/rsc#Account',
        path: ACCOUNT_BASE_PATH,
        exact: true,
        meta: {
          title: adminViewMetaTitleEn('accessSuite:rbac:accountNav'),
        },
      },
    },
  }
}
