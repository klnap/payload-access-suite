import type { Module, ModuleId } from '../module'

/** Validate activation requirements without changing native resource registration order. */
export function validateModuleRegistry(modules: readonly Module[]): void {
  const byId = new Map<ModuleId, Module>()
  for (const module of modules) {
    if (byId.has(module.id))
      throw new Error(`payload-access-suite: duplicate module id "${module.id}"`)
    byId.set(module.id, module)
  }

  for (const module of modules) {
    const required = new Set<ModuleId>()
    for (const dependency of module.requires ?? []) {
      if (dependency === module.id) {
        throw new Error(`payload-access-suite: module "${module.id}" cannot require itself`)
      }
      if (required.has(dependency)) {
        throw new Error(
          `payload-access-suite: module "${module.id}" repeats required dependency "${dependency}"`
        )
      }
      if (!byId.has(dependency)) {
        throw new Error(
          `payload-access-suite: module "${module.id}" requires unavailable module "${dependency}"`
        )
      }
      required.add(dependency)
    }
  }

  const visiting = new Set<ModuleId>()
  const visited = new Set<ModuleId>()
  const visit = (id: ModuleId): void => {
    if (visited.has(id)) return
    if (visiting.has(id))
      throw new Error(`payload-access-suite: module activation dependency cycle includes "${id}"`)
    visiting.add(id)
    for (const dependency of byId.get(id)?.requires ?? []) visit(dependency)
    visiting.delete(id)
    visited.add(id)
  }
  for (const id of byId.keys()) visit(id)
}
