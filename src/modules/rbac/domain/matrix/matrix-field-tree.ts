/** Parent path for nested field permissions (`sync.status` → `sync`). */
export function parentFieldPath(path: string): string | null {
  const idx = path.lastIndexOf('.')
  if (idx <= 0) return null
  return path.slice(0, idx)
}

/** `true` when `path` is a descendant of `ancestor` (dot-separated). */
export function isDescendantFieldPath(path: string, ancestor: string): boolean {
  return path !== ancestor && path.startsWith(`${ancestor}.`)
}
