/**
 * Permission grants are booleans. Any other stored value (a string such as "yes", a number,
 * an object) must never be read as a grant: the ceiling check and the runtime check have to
 * agree on what a grant is. These helpers are the single definition of that rule.
 */

const ENTITY_MAPS = ['collections', 'globals', 'register'] as const

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Returns the dotted path of the first permission leaf that is not `true`, `false`, or absent,
 * or `null` when every leaf is a boolean. `fields` maps are checked one level deeper.
 */
export function findNonBooleanGrantLeaf(permissions: unknown): string | null {
  if (permissions === null || permissions === undefined) return null
  if (!isPlainObject(permissions)) return '(owner)'
  for (const mapName of ENTITY_MAPS) {
    const map = permissions[mapName]
    if (map === undefined || map === null) continue
    if (!isPlainObject(map)) return mapName
    for (const [slug, entity] of Object.entries(map)) {
      if (!isPlainObject(entity)) return `${mapName}.${slug}`
      for (const [op, value] of Object.entries(entity)) {
        if (op === 'fields') {
          if (value === undefined) continue
          if (!isPlainObject(value)) return `${mapName}.${slug}.fields`
          for (const [fieldPath, ops] of Object.entries(value)) {
            if (ops === undefined) continue
            if (!isPlainObject(ops)) return `${mapName}.${slug}.fields.${fieldPath}`
            for (const [fieldOp, flag] of Object.entries(ops)) {
              if (flag !== undefined && typeof flag !== 'boolean') {
                return `${mapName}.${slug}.fields.${fieldPath}.${fieldOp}`
              }
            }
          }
          continue
        }
        if (value !== undefined && typeof value !== 'boolean') {
          return `${mapName}.${slug}.${op}`
        }
      }
    }
  }
  return null
}

/**
 * Returns a copy of `permissions` that keeps only boolean grant leaves. Used on values read
 * back from storage, so a malformed persisted value can never become an effective grant.
 */
export function keepBooleanGrantLeaves<T>(permissions: T): T {
  if (!isPlainObject(permissions)) return permissions
  const out: Record<string, unknown> = { ...permissions }
  for (const mapName of ENTITY_MAPS) {
    const map = out[mapName]
    if (!isPlainObject(map)) {
      if (map !== undefined) delete out[mapName]
      continue
    }
    const cleanMap: Record<string, unknown> = {}
    for (const [slug, entity] of Object.entries(map)) {
      if (!isPlainObject(entity)) continue
      const cleanEntity: Record<string, unknown> = {}
      for (const [op, value] of Object.entries(entity)) {
        if (op === 'fields') {
          if (!isPlainObject(value)) continue
          const cleanFields: Record<string, Record<string, boolean>> = {}
          for (const [fieldPath, ops] of Object.entries(value)) {
            if (!isPlainObject(ops)) continue
            const cleanOps: Record<string, boolean> = {}
            for (const [fieldOp, flag] of Object.entries(ops)) {
              if (typeof flag === 'boolean') cleanOps[fieldOp] = flag
            }
            cleanFields[fieldPath] = cleanOps
          }
          cleanEntity.fields = cleanFields
          continue
        }
        if (typeof value === 'boolean') cleanEntity[op] = value
      }
      cleanMap[slug] = cleanEntity
    }
    out[mapName] = cleanMap
  }
  return out as T
}
