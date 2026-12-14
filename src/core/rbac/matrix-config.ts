import type { RbacMatrixCategory, RbacResourceOptions } from './matrix-categories'
import type { NormalizedRbacRegisterItem } from './register-model'

/**
 * The single transport contract for permission-matrix configuration. A `permissions` field carries it
 * on `admin.custom`; server collections build it and client matrices read it through
 * `readMatrixProps`, so Roles and API Tokens cannot assemble their configuration differently.
 */
export type MatrixFieldCustom = {
  rbacRegisterItems: NormalizedRbacRegisterItem[]
  rbacMatrixCategories: RbacMatrixCategory[]
  rbacResourceOverrides: Record<string, RbacResourceOptions>
  /** Resources a principal may not grant. Only API Tokens set it (Access Suite management is excluded there). */
  rbacExcludedResources?: string[]
  /** Host access callbacks make these resources ineligible for new machine grants. */
  rbacTokenCreationExclusions?: { collections: string[]; globals: string[] }
}

export type MatrixConfigInput = {
  register?: NormalizedRbacRegisterItem[]
  categories?: RbacMatrixCategory[]
  resourceOverrides?: Record<string, RbacResourceOptions>
  excludedResources?: readonly string[]
}

/** Server side: the `admin.custom` payload for a permissions field. */
export function buildMatrixFieldCustom(input: MatrixConfigInput): MatrixFieldCustom {
  return {
    rbacRegisterItems: input.register ?? [],
    rbacMatrixCategories: input.categories ?? [],
    rbacResourceOverrides: input.resourceOverrides ?? {},
    ...(input.excludedResources ? { rbacExcludedResources: [...input.excludedResources] } : {}),
  }
}

/** Client-side props for `PermissionsMatrix`, read from the field's custom data with safe defaults. */
export type MatrixProps = {
  items: NormalizedRbacRegisterItem[]
  categories: RbacMatrixCategory[]
  overrides: Record<string, RbacResourceOptions>
  excludedResources: string[]
}

export function readMatrixProps(custom: unknown): MatrixProps {
  const c = (custom ?? {}) as Partial<MatrixFieldCustom>
  return {
    items: c.rbacRegisterItems ?? [],
    categories: c.rbacMatrixCategories ?? [],
    overrides: c.rbacResourceOverrides ?? {},
    excludedResources: c.rbacExcludedResources ?? [],
  }
}

/** The `custom` payload of a collection's `permissions` field, or undefined when it has none. */
export function matrixCustomFromFields(
  fields: readonly unknown[] | undefined
): Partial<MatrixFieldCustom> | undefined {
  for (const f of fields ?? []) {
    if (f && typeof f === 'object' && 'name' in f && f.name === 'permissions') {
      const admin = (f as { admin?: { custom?: Partial<MatrixFieldCustom> } }).admin
      return admin?.custom
    }
  }
  return undefined
}
