import type { Config } from 'payload'
import type { RbacMatrixCategory, RbacResourceOptions } from '../../../core/rbac/matrix-categories'
import type { RbacModelFieldDef, RbacPermissionModel } from '../../../core/rbac/register-model'

export type PermissionModelContext = { config: Config }
/** Custom authorization resource contributed to the permission matrix. */
export type PermissionModel = RbacPermissionModel
/** Field displayed under one custom permission model. */
export type PermissionModelField = RbacModelFieldDef
/** Presentation category; category IDs do not change stored grant identifiers. */
export type PermissionMatrixCategory = RbacMatrixCategory
/** Presentation metadata for a collection, global, or custom permission model. */
export type PermissionResourceOptions = RbacResourceOptions
/** Additive model contributor, called after configured and built-in models. */
export type PermissionModelExtension = (context: {
  models: readonly PermissionModel[]
}) => PermissionModel[]
/** Matrix labels and ordering affect presentation only, never permission identity or evaluation. */
export type PermissionMatrixOptions = {
  categories?: PermissionMatrixCategory[]
  resources?: Record<string, PermissionResourceOptions>
}
/** Custom resources and presentation configuration for Access Suite's authorization model. */
export type PermissionsOptions = {
  /** Static or Payload-config-derived permission models. */
  models?: PermissionModel[] | ((context: PermissionModelContext) => PermissionModel[])
  /** Additive contributors evaluated after configured and built-in models. */
  extensions?: ReadonlyArray<PermissionModelExtension>
  /** Display organization for the permission editor. */
  matrix?: PermissionMatrixOptions
}
