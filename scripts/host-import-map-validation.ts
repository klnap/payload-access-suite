export type ComponentEntry = 'client' | 'rsc'
export type ComponentReference = `${string}/${ComponentEntry}#${string}`

const COMPONENT_REFERENCE = /@klnap\/payload-access-suite\/(client|rsc)#([A-Za-z0-9_]+)/g
const IMPORT_MAP_KEY = /['"](@klnap\/payload-access-suite\/(?:client|rsc)#[A-Za-z0-9_]+)['"]\s*:/g

export function collectActiveComponentReferences(config: unknown): Set<ComponentReference> {
  const references = new Set<ComponentReference>()
  const visited = new WeakSet<object>()
  const visit = (value: unknown) => {
    if (typeof value === 'string') {
      for (const match of value.matchAll(COMPONENT_REFERENCE)) {
        if (match[0]) references.add(match[0] as ComponentReference)
      }
      return
    }
    if (typeof value !== 'object' || value === null || visited.has(value)) return
    visited.add(value)
    for (const child of Object.values(value)) visit(child)
  }
  visit(config)
  return references
}

function collectImportMapKeys(importMapSource: string): Set<string> {
  return new Set(
    [...importMapSource.matchAll(IMPORT_MAP_KEY)].flatMap((match) => (match[1] ? [match[1]] : []))
  )
}

export function validateHostImportMap(args: {
  activeReferences: Iterable<ComponentReference>
  importMapSource: string
  clientExports: Record<string, unknown>
  rscExports: Record<string, unknown>
}): string[] {
  const importMapKeys = collectImportMapKeys(args.importMapSource)
  const errors: string[] = []

  for (const reference of args.activeReferences) {
    const [entry, name] = reference.split('#')
    const exports = entry.endsWith('/client') ? args.clientExports : args.rscExports
    if (!(name in exports)) errors.push(`Missing package export: ${reference}`)
    if (!importMapKeys.has(reference)) errors.push(`Missing host import-map entry: ${reference}`)
  }

  if (args.importMapSource.includes('@klnap/payload-access-suite/admin/')) {
    errors.push('Stale @klnap/payload-access-suite/admin/ entry in host import map')
  }
  return errors
}
