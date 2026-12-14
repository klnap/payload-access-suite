import { findNonBooleanGrantLeaf } from './grant-leaves'
import { nativeFieldGrant } from './grants'
import type { RolePermissions } from './role-permissions'
import type { PermissionsValue } from './shape'

type FieldsMap = Record<string, Record<string, boolean | undefined> | undefined> | undefined

export type PermEntity =
  | NonNullable<NonNullable<RolePermissions['collections']>[string]>
  | NonNullable<NonNullable<RolePermissions['globals']>[string]>
  | NonNullable<NonNullable<RolePermissions['register']>[string]>

function trueOps(map: PermEntity | undefined): string[] {
  if (!map) return []
  return Object.entries(map)
    .filter(([k, v]) => k !== 'fields' && v === true)
    .map(([k]) => k)
}

function fieldsSubset(subject: FieldsMap, ceiling: FieldsMap): boolean {
  if (!subject) return true
  for (const [path, ops] of Object.entries(subject)) {
    if (!ops) continue
    for (const [op, on] of Object.entries(ops)) {
      if (on === true && ceiling?.[path]?.[op] !== true) return false
    }
  }
  return true
}

function entitySubset(subject: PermEntity | undefined, ceiling: PermEntity | undefined): boolean {
  if (!subject) return true
  const ceilingOps = ceiling as Record<string, boolean | undefined> | undefined
  for (const op of trueOps(subject)) {
    if (ceilingOps?.[op] !== true) return false
  }
  return fieldsSubset(
    (subject as { fields?: FieldsMap }).fields,
    (ceiling as { fields?: FieldsMap } | undefined)?.fields
  )
}

/**
 * True when every granted flag in `subject` is also granted in `ceiling`.
 * SuperAdmin callers should skip this check (no ceiling).
 */
export function isPermissionsSubset(
  subject: PermissionsValue | RolePermissions | null | undefined,
  ceiling: PermissionsValue | RolePermissions | null | undefined,
  change?: { current: RolePermissions; previous: RolePermissions }
): boolean {
  if (!subject) return true
  if (!ceiling) return false
  // Non-boolean leaves are not grants to the ceiling check, so they cannot be ignored by it.
  // Refusing them here keeps the ceiling and runtime checks on the same definition of a grant.
  if (findNonBooleanGrantLeaf(subject) !== null) return false

  for (const kind of ['collections', 'globals'] as const) {
    for (const [slug, row] of Object.entries(subject[kind] ?? {})) {
      if (!entitySubset(row, ceiling[kind]?.[slug])) return false
    }
    // A native entity grant also grants every omitted field. Compare the actor's
    // denials against the complete proposed row, including denials on ancestors.
    // On token updates, rights already held by the token are not additions.
    const current = change?.current ?? subject
    for (const slug of Object.keys(current[kind] ?? {})) {
      for (const [path, flags] of Object.entries(ceiling[kind]?.[slug]?.fields ?? {})) {
        for (const op of ['read', 'create', 'update'] as const) {
          if (flags[op] !== false || !nativeFieldGrant(current, kind, slug, path, op)) continue
          if (!change || !nativeFieldGrant(change.previous, kind, slug, path, op)) return false
        }
      }
    }
  }

  const subjectRegister = (subject as PermissionsValue).register
  const ceilingRegister = (ceiling as PermissionsValue).register
  for (const [id, row] of Object.entries(subjectRegister ?? {})) {
    if (!entitySubset(row, ceilingRegister?.[id])) return false
  }

  return true
}

/** Collection/global visible on matrix when caller has ≥1 op on it. */
export function entityHasAnyOp(row: PermEntity | undefined): boolean {
  return trueOps(row).length > 0
}

export function opAllowed(
  ceiling: PermissionsValue | RolePermissions | 'super-admin' | null | undefined,
  kind: 'collections' | 'globals' | 'register',
  id: string,
  op: string
): boolean {
  if (ceiling === 'super-admin') return true
  if (!ceiling) return false
  if (kind === 'register') {
    const reg = (ceiling as PermissionsValue).register
    return reg?.[id]?.[op as 'read'] === true
  }
  const bucket = ceiling[kind] as Record<string, PermEntity> | undefined
  const row = bucket?.[id] as Record<string, boolean | undefined> | undefined
  return row?.[op] === true
}
