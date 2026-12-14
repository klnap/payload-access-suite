export const SUPER_ADMIN_SYSTEM_ROLE = 'super-admin'
export const SUPER_ADMIN_ROLE_NAME = 'Super Admin'

export function isSuperAdminRole(role: unknown): boolean {
  return (
    typeof role === 'object' &&
    role !== null &&
    Object.hasOwn(role, 'pasSystemRole') &&
    (role as { pasSystemRole?: unknown }).pasSystemRole === SUPER_ADMIN_SYSTEM_ROLE
  )
}
