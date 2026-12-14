import { adminViewMetaTitleEn } from '../../admin/admin-view-meta-title'
import type { Module } from '../../plugin/module'
import { SESSION_ENDED_PATH, SIGN_OUT_PATH } from '../../shared/paths/auth-view-paths'
import { createPasswordEndpoints } from './methods/email-and-password/endpoints/passwords'

export function createAuthModule(options: Parameters<typeof createPasswordEndpoints>[0]): Module {
  return {
    id: 'auth',
    endpoints: createPasswordEndpoints(options),
    views: {
      login: {
        Component: '@klnap/payload-access-suite/rsc#Login',
      },
      forgot: { Component: '@klnap/payload-access-suite/rsc#ForgotPassword' },
      logout: {
        Component: '@klnap/payload-access-suite/rsc#Logout',
        path: SIGN_OUT_PATH,
        exact: true,
        meta: {
          title: adminViewMetaTitleEn('accessSuite:rbac:adminViewTitleSignOut'),
        },
      },
      inactivity: {
        Component: '@klnap/payload-access-suite/rsc#LogoutInactivity',
        path: SESSION_ENDED_PATH,
        exact: true,
        meta: {
          title: adminViewMetaTitleEn('accessSuite:rbac:adminViewTitleSessionEnded'),
        },
      },
      resetPassword: {
        Component: '@klnap/payload-access-suite/rsc#ResetPassword',
        path: '/reset-password',
        exact: true,
        meta: {
          title: adminViewMetaTitleEn('accessSuite:rbac:adminViewTitleResetPassword'),
        },
      },
      setPassword: {
        Component: '@klnap/payload-access-suite/rsc#SetPassword',
        path: '/set-password',
        exact: true,
        meta: {
          title: adminViewMetaTitleEn('accessSuite:rbac:adminViewTitleSetPassword'),
        },
      },
    },
  }
}
