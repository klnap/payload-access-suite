/** Unique, non-empty ids in a deterministic order. */
export function sortUnique(ids: readonly string[]): string[] {
  return [...new Set(ids.filter(Boolean))].sort((a, b) => a.localeCompare(b))
}
