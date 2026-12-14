/** Access Suite access hub — relative to `routes.admin`. */
export const ACCESS_BASE_PATH = '/access' as const

const ACCESS_VIEW_QUERY = 'view' as const

export const ACCESS_TAB_PREF_KEY = 'access-tab' as const

const ACCESS_TABS = ['users', 'invitations', 'roles'] as const

export type AccessTab = (typeof ACCESS_TABS)[number]

export function isAccessTab(value: unknown): value is AccessTab {
  return typeof value === 'string' && (ACCESS_TABS as readonly string[]).includes(value)
}

/** Collection slug behind an access tab — `users` maps to the resolved `admin.user` slug. */
export function accessCollectionSlug(tab: AccessTab, usersSlug = 'users'): string {
  return tab === 'users' ? usersSlug : tab
}

export function accessCollectionListPath(
  tab: AccessTab,
  usersSlug = 'users'
): `/collections/${string}` {
  return `/collections/${accessCollectionSlug(tab, usersSlug)}`
}

function normalizePath(pathname: string): string {
  return pathname.replace(/\/$/, '') || '/'
}

function adminBase(adminRoute: string): string {
  return normalizePath(adminRoute || '/')
}

function collectionPath(adminRoute: string, tab: AccessTab, usersSlug: string): string {
  const base = adminBase(adminRoute)
  const segment = accessCollectionListPath(tab, usersSlug)
  return base === '/' ? segment : `${base}${segment}`
}

/** `/admin/collections/users` (list or document under that collection). */
export function parseAccessTabFromPath(
  pathname: string | null,
  adminRoute: string,
  usersSlug = 'users'
): AccessTab | null {
  if (!pathname) return null
  const path = normalizePath(pathname)
  for (const tab of ACCESS_TABS) {
    const list = collectionPath(adminRoute, tab, usersSlug)
    if (path === list || path.startsWith(`${list}/`)) return tab
  }
  return null
}

export function parseAccessViewParam(
  searchParams: Record<string, string | string[] | undefined> | null | undefined
): AccessTab | null {
  const raw = searchParams?.[ACCESS_VIEW_QUERY]
  const value = Array.isArray(raw) ? raw[0] : raw
  return isAccessTab(value) ? value : null
}

/** List query params for Payload — drops the access `view` selector. */
export function listSearchParamsWithoutView(
  searchParams: Record<string, string | string[] | undefined> | null | undefined
): Record<string, string | string[] | undefined> {
  if (!searchParams) return {}
  const { [ACCESS_VIEW_QUERY]: _view, ...rest } = searchParams
  return rest
}
