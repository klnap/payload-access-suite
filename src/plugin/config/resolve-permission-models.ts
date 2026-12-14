import type { Config } from 'payload'
import {
  definePermissionModel,
  type NormalizedRbacRegisterItem,
  normalizeRbacRegisterItem,
  type RbacPermissionModel,
} from '../../core/rbac/register-model'
import type { AccessSuiteConfig } from './types'

/** Resolve configured models, then additive host extensions. */
export function resolveRbacRegisterConfig(
  options: Pick<AccessSuiteConfig, 'permissions'>,
  config: Config
): NormalizedRbacRegisterItem[] {
  const items: NormalizedRbacRegisterItem[] = []
  const seenIds = new Set<string>()

  const add = (raw: RbacPermissionModel) => {
    const normalized = normalizeRbacRegisterItem(definePermissionModel(raw))
    if (seenIds.has(normalized.id)) {
      throw new Error(`rbac: duplicate register model id "${normalized.id}"`)
    }
    seenIds.add(normalized.id)
    items.push(normalized)
  }

  const configuredModels = options.permissions?.models
  const models =
    typeof configuredModels === 'function' ? configuredModels({ config }) : configuredModels
  if (models !== undefined && !Array.isArray(models)) {
    throw new Error('accessSuite: permissions.models must resolve to an array')
  }
  for (const model of models ?? []) add(model)

  for (const extend of options.permissions?.extensions ?? []) {
    const extendedModels = extend({ models: items })
    if (!Array.isArray(extendedModels)) {
      throw new Error('accessSuite: permissions.extensions entries must return PermissionModel[]')
    }
    for (const model of extendedModels) add(model)
  }

  return items
}
