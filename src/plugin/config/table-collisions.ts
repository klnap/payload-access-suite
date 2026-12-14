import type { CollectionConfig, Field, GlobalConfig } from 'payload'

type Entity = Pick<CollectionConfig | GlobalConfig, 'slug' | 'dbName' | 'fields'>

/** Payload's default table naming (`to-snake-case`): camelCase and separators become underscores. */
function snakeCase(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()
}

function entityTable(entity: Entity): string {
  const custom = entity.dbName
  if (typeof custom === 'string' && custom) return custom
  if (typeof custom === 'function') {
    try {
      const resolved = custom({ tableName: undefined })
      if (resolved) return resolved
    } catch {
      // A name that depends on the parent table cannot be a top-level collision.
    }
  }
  return snakeCase(entity.slug)
}

/** Tables Payload derives from named nested fields (arrays, many-valued selects, blocks). */
function fieldTables(fields: readonly Field[], path: string, out: Set<string>) {
  for (const field of fields) {
    const name = 'name' in field && typeof field.name === 'string' ? snakeCase(field.name) : null
    const next = name ? `${path}_${name}` : path
    if (field.type === 'array' && name) out.add(next)
    if (field.type === 'select' && field.hasMany && name) out.add(next)
    if (field.type === 'blocks' && name) {
      for (const block of field.blocks) out.add(`${path}_blocks_${snakeCase(block.slug)}`)
    }
    if (field.type === 'tabs') {
      for (const tab of field.tabs) {
        const tabPath = 'name' in tab && tab.name ? `${path}_${snakeCase(tab.name)}` : path
        fieldTables(tab.fields, tabPath, out)
      }
    } else if ('fields' in field && Array.isArray(field.fields)) {
      fieldTables(field.fields, next, out)
    }
  }
}

/** Database tables an entity occupies: its own, relationship/locale/version companions, and nested-field tables. */
function occupiedTables(entity: Entity): Set<string> {
  const base = entityTable(entity)
  const tables = new Set([base, `${base}_rels`, `${base}_locales`, `_${base}_v`])
  fieldTables(entity.fields ?? [], base, tables)
  return tables
}

/**
 * Fail before any schema operation when a host entity would occupy a table that Access Suite owns
 * (for example `dbName: 'pas_accounts'`, a slug that snake-cases to it, or an array field whose
 * generated table is that name). Ordinary names that merely resemble ours (`accounts`) are accepted.
 */
export function assertNoOwnedTableCollision(
  host: readonly Entity[],
  owned: readonly Pick<CollectionConfig, 'slug'>[]
) {
  const reserved = new Map(owned.map((entity) => [entityTable(entity as Entity), entity.slug]))
  for (const entity of host) {
    for (const table of occupiedTables(entity)) {
      const owner = reserved.get(table)
      if (owner) {
        throw new Error(
          `payload-access-suite: "${entity.slug}" would create database table "${table}", which is owned by Access Suite ("${owner}"); rename the collection, its dbName, or the field`
        )
      }
    }
  }
}
