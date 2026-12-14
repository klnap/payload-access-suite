/**
 * Missing Super Admin:
 * - production → fatal onInit (unless PAS_BOOTSTRAP=1 for CLI/seed)
 * - development → CLI creates the first Super Admin
 */
export function isSuperAdminBootstrapAllowed(): boolean {
  if (process.env.PAS_BOOTSTRAP === '1') return true
  return process.env.NODE_ENV !== 'production'
}

export const MISSING_SUPER_ADMIN_PROD_MESSAGE =
  'payload-access-suite: no Super Admin — run `payload-access-suite create-super-admin --email <addr>` in an interactive terminal and enter the password at the hidden prompt (never pass a password on the command line) before starting production, or seed a Super Admin with PAS_BOOTSTRAP=1'
