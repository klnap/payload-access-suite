import type { PasswordsApi } from '../../modules/auth/api-types'
import type { InvitationsApi } from '../../modules/invitations/api-types'
import type { PermissionsApi } from '../../modules/rbac/api-types'
import type { SessionsApi } from '../../modules/sessions/api-types'
import type { UsersApi } from '../../modules/users/api-types'

/** Aggregate operational surface composed from its owning Access Suite domain contracts. */
export type AccessSuiteApi = {
  users: UsersApi
  sessions: SessionsApi
  invitations: InvitationsApi
  passwords: PasswordsApi
  permissions: PermissionsApi
}
