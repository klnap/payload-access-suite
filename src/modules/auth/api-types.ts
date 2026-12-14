/** Trusted server password operations. Callers must establish authorization where required. */
export type PasswordsApi = {
  /** Set a password through the trusted server API. Never expose as an unauthenticated route. */
  set: (args: { userId: string | number; password: string }) => Promise<{ status: true }>
  /** Change a password after verifying the current password and request session. */
  change: (args: {
    userId: string | number
    currentPassword: string
    newPassword: string
    headers: Headers
  }) => Promise<{ status: true }>
  /** Send a password-reset email through a server operation authorized by the host. */
  sendReset: (args: { userId: string | number; redirectTo?: string }) => Promise<{ ok: true }>
  /** Send a password-setup email through a server operation authorized by the host. */
  sendSet: (args: { userId: string | number; redirectTo?: string }) => Promise<{ ok: true }>
  /** Request reset or setup email without disclosing whether the address exists. */
  requestEmail: (args: { email: string; sourceAddress?: string }) => Promise<{ ok: true }>
}
