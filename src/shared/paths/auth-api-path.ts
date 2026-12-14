/** Access Suite authentication mount (sign-in, sign-out), handled by Payload root endpoints. */
export const ACCESS_SUITE_AUTH_API_BASE_PATH = '/api/access-suite/auth'

export function accessSuiteAuthApiUrl(relativePath: string): string {
  const p = relativePath.startsWith('/') ? relativePath : `/${relativePath}`
  return `${ACCESS_SUITE_AUTH_API_BASE_PATH}${p}`
}
