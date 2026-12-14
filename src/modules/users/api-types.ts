import type { UserAuthAccountInsights } from './domain/user-auth-account-insights'

type UserCreation = {
  email: string
  firstName: string
  lastName: string
  roleIds: Array<string | number>
  /** Application-owned fields of the host users collection; managed fields are rejected. */
  data?: Record<string, unknown>
} & (
  | { skipInvite?: false }
  | ({ skipInvite: true } & (
      | { id?: never; idempotencyKey?: never }
      | { id: string | number; idempotencyKey?: never }
      | { id?: never; idempotencyKey: string }
    ))
)

/** Server operations for Access Suite-managed human users. Host authorization remains the caller's duty. */
export type UsersApi = {
  /** Issue an invitation or provision directly. Retry keys are scoped to this Access Suite users collection. */
  create: (
    input: UserCreation
  ) => Promise<
    | { id: string | number; email: string }
    | { email: string; invitationId: string | number; inviteUrl: string; emailSent: boolean }
  >
  /** Replace the role assignment of an existing user through the guarded lifecycle. */
  setRoles: (args: {
    userId: string | number
    roleIds: Array<string | number>
  }) => Promise<{ ok: true }>
  /** Delete a human user through the guarded lifecycle path. */
  delete: (args: { userId: string | number }) => Promise<{ ok: boolean }>
  /** Whether the user has a Better Auth email/password credential. */
  hasPasswordLogin: (args: { userId: string | number }) => Promise<boolean>
  /** Return account-method status used by Access Suite account and user administration views. */
  getAuthAccountInsights: (args: { userId: string | number }) => Promise<UserAuthAccountInsights>
}
