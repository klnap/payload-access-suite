import { APIError, type CollectionConfig } from 'payload'
import type { RolePermissions } from '../../../core/permissions/role-permissions'
import type { PermissionCatalog } from '../../../core/rbac/permission-catalog'
import { API_TOKENS_COLLECTION_SLUG } from '../../../core/rbac/principals'
import { lockInRequestTransaction } from '../../../database/postgres/drizzle-access'
import { advisoryKeyForMaterial } from '../../../database/postgres/locks'
import { loadCurrentUserActor } from '../../../payload/context/current-user-actor'
import { isAnonymousRemoteRequest } from '../../../payload/context/is-anonymous-remote-request'
import { invalidateApiTokenAuthorizationCache } from '../../rbac/index'
import { canonicalApiTokenId, createApiToken, deriveApiTokenStatus } from '../domain/api-token'
import { assertApiTokenPermissionsAssignable } from '../domain/api-token-rules'

export function activeHuman(
  user: unknown,
  usersSlug: string
): user is {
  id: string | number
  collection: string
  isActive: true
  provisioningStatus?: string
  email?: unknown
} {
  if (!user || typeof user !== 'object') return false
  const value = user as Record<string, unknown>
  return (
    value.collection === usersSlug &&
    (typeof value.id === 'string' || typeof value.id === 'number') &&
    value.isActive === true &&
    (value.provisioningStatus == null || value.provisioningStatus === 'none')
  )
}

function actorLabel(user: unknown): string | null {
  if (!user || typeof user !== 'object') return null
  const value = user as Record<string, unknown>
  return String(value.email ?? value.id ?? '') || null
}

/** Identifier of a relationship value, whether stored as id, populated document or wrapper object. */
function relationId(value: unknown): string | null {
  if (value == null || value === '') return null
  if (typeof value === 'object' && 'id' in value) return String((value as { id: unknown }).id)
  return String(value)
}

/**
 * Canonical comparison for values Payload normalizes: dates may arrive as Date or ISO string, and
 * relationships as id or populated document. Only a real difference counts as a change.
 */
function sameStoredValue(next: unknown, previous: unknown): boolean {
  if (next === undefined) return true
  if (next == null || previous == null) return next == null && previous == null
  if (next instanceof Date || previous instanceof Date) {
    return new Date(next as string).getTime() === new Date(previous as string).getTime()
  }
  if (typeof next === 'object' || typeof previous === 'object') {
    return relationId(next) === relationId(previous)
  }
  return String(next) === String(previous)
}

const IMMUTABLE_TOKEN_FIELDS = [
  'tokenDigest',
  'createdBy',
  'createdByLabel',
  'revokedAt',
  'revokedByLabel',
] as const

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

/** Lifecycle, immutability and disclosure rules of the API Token collection. */
export function createApiTokenHooks(args: {
  secret: string
  usersSlug: string
  catalog: PermissionCatalog
}): NonNullable<CollectionConfig['hooks']> {
  const { catalog } = args
  return {
    beforeOperation: [
      // Before access and before the original document is loaded: concurrent revocation cannot be
      // overwritten by stale normalized data, and the update sees the committed token state.
      async ({ args, operation, req }) => {
        const id = (args as { id?: unknown }).id
        if (operation !== 'update' || id == null || isAnonymousRemoteRequest(req)) return
        await lockInRequestTransaction(
          req,
          advisoryKeyForMaterial(`api-token:${canonicalApiTokenId(id as string | number)}`),
          'API token updates require a database transaction'
        )
      },
    ],
    beforeValidate: [
      ({ data, operation, originalDoc, req }) => {
        const next = record(data)
        const previous = record(originalDoc)
        if (operation === 'create') {
          if (req.context.accessSuiteApiTokenIssue !== true) {
            throw new APIError('Create API tokens through the secure issue action', 403)
          }
          if (!activeHuman(req.user, args.usersSlug)) {
            throw new APIError('An active human user must create API tokens', 403)
          }
          // Only a supplied value counts: Payload may leave untouched system keys present but undefined.
          const suppliedSystemField = IMMUTABLE_TOKEN_FIELDS.some(
            (field) => next[field] !== undefined && next[field] !== null
          )
          if (suppliedSystemField) {
            throw new APIError('API token system fields cannot be supplied', 400)
          }
        } else if (operation === 'update') {
          if (deriveApiTokenStatus(previous) !== 'active') {
            throw new APIError('Only active API tokens can be edited', 409)
          }
          const before = previous.expiresAt == null ? null : Date.parse(String(previous.expiresAt))
          const after = next.expiresAt == null ? null : Date.parse(String(next.expiresAt))
          if ('expiresAt' in next && before !== after) {
            throw new APIError('API token expiration cannot be changed', 400)
          }
          // Payload echoes persisted values in normalized update data; only a real change is refused.
          for (const field of IMMUTABLE_TOKEN_FIELDS) {
            if (field in next && !sameStoredValue(next[field], previous[field])) {
              throw new APIError('API token system fields cannot be changed', 400)
            }
          }
        }
        return data
      },
    ],
    beforeChange: [
      async ({ data, operation, originalDoc, req }) => {
        const actor = await loadCurrentUserActor(req, args.usersSlug)
        if (!activeHuman(actor, args.usersSlug)) {
          throw new APIError('An active human user must manage API tokens', 403)
        }
        const next = { ...record(data) }
        const previous = record(originalDoc)
        if (operation === 'create') {
          const { token, digest } = createApiToken(args.secret)
          next.tokenDigest = digest
          next.createdBy = String(actor.id)
          next.createdByLabel = actorLabel(actor)
          next.revokedAt = null
          next.revokedByLabel = null
          next.lastUsedAt = null
          req.context.createdApiToken = token
        } else {
          if (previous.revokedAt != null && 'permissions' in next) {
            if (JSON.stringify(next.permissions) !== JSON.stringify(previous.permissions)) {
              throw new APIError('Revoked API tokens cannot change permissions', 409)
            }
          }
          next.tokenDigest = previous.tokenDigest
          next.createdBy = previous.createdBy
          next.createdByLabel = previous.createdByLabel
          next.lastUsedAt = previous.lastUsedAt
          if (previous.revokedAt != null || next.revoke === true) {
            next.revokedAt = previous.revokedAt ?? new Date()
            next.revokedByLabel = previous.revokedByLabel ?? actorLabel(actor)
          } else {
            next.revokedAt = null
            next.revokedByLabel = null
          }
        }
        delete next.revoke
        const permissions =
          operation === 'create'
            ? (next.permissions ?? {})
            : (next.permissions ?? previous.permissions ?? {})
        try {
          assertApiTokenPermissionsAssignable(
            permissions as RolePermissions,
            operation === 'create' ? {} : previous.permissions,
            actor as never,
            catalog
          )
        } catch (error) {
          throw new APIError((error as Error).message, 403)
        }
        next.permissions = permissions
        return next as typeof data
      },
    ],
    afterRead: [
      ({ doc }) => {
        const safeDoc = { ...record(doc) }
        delete safeDoc.tokenDigest
        delete safeDoc.createdApiToken
        safeDoc.status = deriveApiTokenStatus(safeDoc)
        return safeDoc
      },
    ],
    afterChange: [
      ({ doc, operation, req }) => {
        invalidateApiTokenAuthorizationCache(req)
        if (operation !== 'create') return doc
        const token = req.context.createdApiToken
        if (typeof token !== 'string') return doc
        if (req.context.accessSuiteApiTokenIssue !== true) return doc
        const result: Record<string, unknown> = {
          ...record(doc),
          createdApiToken: token,
        }
        delete result.tokenDigest
        delete req.context.createdApiToken
        return result as unknown as typeof doc
      },
    ],
    afterDelete: [({ req }) => invalidateApiTokenAuthorizationCache(req)],
    beforeDelete: [
      async ({ id, req }) => {
        const token = record(
          await req.payload.findByID({
            collection: API_TOKENS_COLLECTION_SLUG,
            id,
            depth: 0,
            overrideAccess: true,
            req,
          })
        )
        if (deriveApiTokenStatus(token) === 'active') {
          throw new APIError('Revoke or expire the API token before deleting it', 409)
        }
      },
    ],
  }
}
