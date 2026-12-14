import { ACCOUNT_API_PATH } from './account-api-paths'

/** Payload custom Access Suite HTTP routes (`/api` + path). */
export const API_PATH = {
  invitations: {
    invite: '/access-suite/invitations/invite',
    validate: '/access-suite/invitations/validate',
    revoke: '/access-suite/invitations/revoke',
    resend: '/access-suite/invitations/resend',
  },
  users: {
    requestPasswordEmail: '/access-suite/users/request-password-email',
    sendPasswordReset: '/access-suite/users/send-password-reset',
    sessions: '/access-suite/users/sessions',
  },
  sessions: {
    list: '/access-suite/sessions',
    revoke: '/access-suite/sessions/revoke',
  },
  account: ACCOUNT_API_PATH,
} as const
