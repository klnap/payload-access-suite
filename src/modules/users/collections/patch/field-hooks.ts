import type { Field, FieldHook } from 'payload'
import { canManageUserSessionsById } from '../../../sessions/index'
import {
  loadAdminUserSessions,
  loadUserAuthAccountInsights,
  shouldEnrichUserAdminDocument,
} from '../../services/user-document-enrichment'

function authInsightsAfterRead(usersSlug: string): FieldHook {
  return async ({ req, siblingData }) => {
    if (siblingData?.id == null) return null
    if (!shouldEnrichUserAdminDocument(req, usersSlug)) return null
    try {
      return await loadUserAuthAccountInsights({
        payload: req.payload,
        userId: String(siblingData.id),
      })
    } catch {
      return null
    }
  }
}

const copyRequestHeaders = (req: { headers?: HeadersInit }): Headers => {
  const out = new Headers()
  if (!req.headers) return out
  const source = req.headers instanceof Headers ? req.headers : new Headers(req.headers)
  source.forEach((value, key) => {
    out.set(key, value)
  })
  return out
}

function adminSessionsAfterRead(usersSlug: string): FieldHook {
  return async ({ req, siblingData }) => {
    if (siblingData?.id == null) return []
    if (!shouldEnrichUserAdminDocument(req, usersSlug)) return []
    const actor = req.user
    const targetUserId = String(siblingData.id)
    // Authorize against the target as stored (roles populated from the database), not
    // `siblingData`: the admin edit view reads at depth 0, where roles are bare ids.
    if (
      !actor ||
      !(await canManageUserSessionsById({
        payload: req.payload,
        actor: actor as never,
        targetUserId,
        usersCollectionSlug: usersSlug,
      }))
    ) {
      return []
    }
    try {
      return await loadAdminUserSessions({
        payload: req.payload,
        userId: String(siblingData.id),
        headers: copyRequestHeaders(req),
      })
    } catch {
      return { status: 'error' }
    }
  }
}

export function ensureAccountEnrichmentFields(fields: Field[], usersSlug: string): Field[] {
  if (!fields.some((f) => 'name' in f && f.name === 'authAccountInsights')) {
    fields.push({
      name: 'authAccountInsights',
      type: 'json',
      virtual: true,
      admin: {
        hidden: true,
        readOnly: true,
        disableListColumn: true,
        disableListFilter: true,
      },
      hooks: {
        afterRead: [authInsightsAfterRead(usersSlug)],
      },
    } as Field)
  }
  if (!fields.some((f) => 'name' in f && f.name === 'adminUserSessions')) {
    fields.push({
      name: 'adminUserSessions',
      type: 'json',
      virtual: true,
      admin: {
        hidden: true,
        disableListColumn: true,
        disableListFilter: true,
      },
      hooks: {
        afterRead: [adminSessionsAfterRead(usersSlug)],
      },
    } as Field)
  }
  return fields
}
