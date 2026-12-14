const ACCOUNT_BASE = '/access-suite/account'

/** Self-service account Access Suite routes — `link` per sign-in method slug. */
export const ACCOUNT_LINK_METHOD = {
  password: 'password',
  passwordReset: 'password-reset',
} as const

function accountLinkPath(method: string): string {
  return `${ACCOUNT_BASE}/link/${method}`
}

export const ACCOUNT_API_PATH = {
  changePassword: `${ACCOUNT_BASE}/change-password`,
  link: {
    password: accountLinkPath(ACCOUNT_LINK_METHOD.password),
    passwordReset: accountLinkPath(ACCOUNT_LINK_METHOD.passwordReset),
  },
} as const
