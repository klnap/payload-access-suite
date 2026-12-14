/** Single `token` query value from a password reset or set link; null when missing, empty or duplicated. */
export function readPasswordTokenFromQuery(search: string): string | null {
  const values = new URLSearchParams(search).getAll('token')
  const token = values.length === 1 ? values[0] : undefined
  return token ? token : null
}
