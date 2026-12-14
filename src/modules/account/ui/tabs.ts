import { ACCOUNT_BASE_PATH, ACCOUNT_SESSIONS_PATH } from '../../../shared/paths/account-paths'

export type AccountTabId = 'overview' | 'sessions'

export const ACCOUNT_TABS: {
  id: AccountTabId
  path: string
  labelKey: `accessSuite:rbac:${string}`
}[] = [
  { id: 'overview', path: ACCOUNT_BASE_PATH, labelKey: 'accessSuite:rbac:accountNav' },
  { id: 'sessions', path: ACCOUNT_SESSIONS_PATH, labelKey: 'accessSuite:rbac:accountTabSessions' },
]

function normalizePath(pathname: string): string {
  return pathname.replace(/\/$/, '') || '/'
}

function adminBase(adminRoute: string): string {
  return normalizePath(adminRoute || '/')
}

function accountPath(adminRoute: string, relativePath: string): string {
  const base = adminBase(adminRoute)
  const segment = normalizePath(relativePath)
  return base === '/' ? segment : `${base}${segment}`
}

export function accountViewPath(tab: AccountTabId): string {
  const match = ACCOUNT_TABS.find((item) => item.id === tab)
  return match?.path ?? ACCOUNT_BASE_PATH
}

export function accountTabLabelKey(tab: AccountTabId): `accessSuite:rbac:${string}` {
  const match = ACCOUNT_TABS.find((item) => item.id === tab)
  return match?.labelKey ?? 'accessSuite:rbac:accountNav'
}

/** Active tab for `/account` routes. */
export function parseAccountTabFromPath(
  pathname: string | null,
  adminRoute: string
): AccountTabId | null {
  if (!pathname) return null
  const path = normalizePath(pathname)
  for (const tab of ACCOUNT_TABS) {
    const full = accountPath(adminRoute, tab.path)
    if (path === full) return tab.id
  }
  return null
}
