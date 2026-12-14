import type { RolePermissions } from '../../../core/permissions/role-permissions'
import {
  API_TOKENS_COLLECTION_SLUG,
  deriveApiTokenStatus,
  isApiTokenPrincipal,
} from '../../../core/rbac/principals'

type UserLike = {
  id?: string | number
  collection?: string
  accessSuiteApiTokenPrincipal?: boolean
  accessSuiteApiTokenRejected?: boolean
  roles?: unknown
  permissions?: unknown
  status?: unknown
  isActive?: boolean
  expiresAt?: unknown
  revokedAt?: unknown
}

type AccessRequest = {
  user?: unknown
  transactionID?: unknown
  payload: {
    find: (args: Record<string, unknown>) => Promise<{ docs: unknown[] }>
    findByID: (args: Record<string, unknown>) => Promise<unknown>
  }
}

type ApiTokenAuthorization = {
  valid: boolean
  status: 'active' | 'expired' | 'revoked'
  permissions?: unknown
}

// Payload's Local API reuses req but can replace req.context. Never share a
// transaction's role lookup or a token snapshot with the next transaction.
type RequestState = {
  transactionID?: unknown
  tokens?: Map<string, Promise<ApiTokenAuthorization>>
  loading?: { user: UserLike; roles: unknown; pending: Promise<void> }
  effective?: { user: object; signature: string; permissions: RolePermissions | null }
  refresh?: boolean
  hydrated?: boolean
}
const requests = new WeakMap<object, RequestState>()

function stateFor(req: { transactionID?: unknown }): RequestState {
  const prior = requests.get(req)
  if (prior && prior.transactionID === req.transactionID) return prior
  const state = { transactionID: req.transactionID, refresh: prior?.refresh || prior?.hydrated }
  requests.set(req, state)
  return state
}

export function requestPermissions(
  req: { transactionID?: unknown },
  user: { roles?: unknown },
  calculate: () => RolePermissions | null
): RolePermissions | null {
  if (isApiTokenPrincipal(user) || !Array.isArray(user.roles)) return calculate()
  const state = stateFor(req)
  // Role documents are mutable, including in-place changes to nested JSON.
  // Compare just the authorization inputs, never the document or native result.
  const signature = JSON.stringify(
    user.roles.map((role) => [role?.pasSystemRole, role?.permissions])
  )
  const cached = state.effective
  if (cached?.user === user && cached.signature === signature) return cached.permissions
  const permissions = calculate()
  state.effective = { user, signature, permissions }
  return permissions
}

async function resolveRoleDocs(
  req: AccessRequest,
  user: UserLike,
  state: RequestState,
  usersSlug: string
): Promise<void> {
  const original = user
  const originalRoles = user.roles
  if (state.refresh && user.collection === usersSlug && user.id != null) {
    const current = (await req.payload.findByID({
      collection: usersSlug,
      id: user.id,
      depth: 0,
      overrideAccess: true,
      req,
      select: { roles: true, isActive: true, provisioningStatus: true, deletedAt: true },
    })) as UserLike | null
    if (!current) throw new Error('Authorization principal no longer exists')
    user = { ...user, ...current, roles: current.roles ?? [] }
  }
  const commit = (roles: unknown[]) => {
    if (
      requests.get(req) !== state ||
      req.user !== original ||
      state.transactionID !== req.transactionID ||
      original.roles !== originalRoles
    )
      throw new Error('Authorization changed during role resolution')
    user.roles = roles
    req.user = user
    state.hydrated = true
    state.refresh = false
  }
  if (!Array.isArray(user.roles)) return
  const isId = (r: unknown) => typeof r === 'string' || typeof r === 'number'
  const ids = user.roles.filter(isId).map(String)
  if (ids.length === 0) {
    if (state.refresh) commit(user.roles)
    return
  }
  const found = await req.payload.find({
    collection: 'roles',
    where: { id: { in: ids } },
    limit: ids.length,
    select: { id: true, name: true, pasSystemRole: true, permissions: true },
    depth: 0,
    overrideAccess: true,
    pagination: false,
    req,
  })
  const byId = new Map(found.docs.map((d) => [String((d as { id: unknown }).id), d]))
  commit(
    user.roles.map((r) => (isId(r) ? (byId.get(String(r)) ?? null) : r)).filter((r) => r !== null)
  )
}

function resolveApiTokenAuthorization(
  req: AccessRequest,
  id: string | number
): Promise<ApiTokenAuthorization> {
  const state = stateFor(req)
  state.tokens ??= new Map()
  const cache = state.tokens
  const key = String(id)
  const existing = cache.get(key)
  if (existing) return existing

  const pending = (async (): Promise<ApiTokenAuthorization> => {
    try {
      const token = (await req.payload.findByID({
        collection: API_TOKENS_COLLECTION_SLUG,
        id,
        depth: 0,
        overrideAccess: true,
        req,
      })) as Record<string, unknown> | null
      const status = deriveApiTokenStatus({
        revokedAt: token?.revokedAt,
        expiresAt: token?.expiresAt,
      })
      return {
        valid: Boolean(token) && status === 'active',
        status,
        permissions: token?.permissions,
      }
    } catch {
      return { valid: false, status: 'revoked' }
    }
  })()
  cache.set(key, pending)
  return pending
}

/** Drop request-local token state after a security-sensitive write. */
export function invalidateApiTokenAuthorizationCache(req: object): void {
  const state = requests.get(req)
  if (state) state.tokens = undefined
}

/** The next check must re-read membership as well as the role documents. */
export function invalidateRoleAuthorization(req: { transactionID?: unknown }): void {
  requests.set(req, { transactionID: req.transactionID, refresh: true })
}

/** Resolve current roles or token grants before access callbacks evaluate the principal. */
export async function ensureRoleDocs(req: AccessRequest, usersSlug = 'users'): Promise<void> {
  const user = req.user as UserLike | undefined
  if (!user) return
  if (!isApiTokenPrincipal(user)) {
    const state = stateFor(req)
    const loading = state.loading
    if (loading?.user === user && loading.roles === user.roles) return loading.pending
    if (
      !state.refresh &&
      (!Array.isArray(user.roles) || user.roles.every((role) => typeof role === 'object'))
    )
      return
    const pending = resolveRoleDocs(req, user, state, usersSlug)
    state.loading = { user, roles: user.roles, pending }
    try {
      await pending
    } finally {
      if (state.loading?.pending === pending) state.loading = undefined
    }
    return
  }
  if (user.accessSuiteApiTokenRejected || user.id == null) {
    user.isActive = false
    user.permissions = undefined
    user.status = 'revoked'
    return
  }
  const state = await resolveApiTokenAuthorization(req, user.id)
  user.permissions = state.valid ? state.permissions : undefined
  user.status = state.status
  user.isActive = state.valid
  user.roles = []
  user.collection = API_TOKENS_COLLECTION_SLUG
}
