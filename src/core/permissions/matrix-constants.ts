/** Access-management collections — Permissions matrix "Access management" section. `usersSlug` is the resolved `admin.user`. */
export function authMatrixSlugs(usersSlug = 'users'): ReadonlySet<string> {
  return new Set([usersSlug, 'roles', 'invitations', 'api-tokens'])
}

/**
 * Hidden in document UI (`admin.hidden`) but still field-level RBAC rows
 * (`firstName` and `lastName`, edited via custom `UserIdentityField`).
 */
export const MATRIX_INCLUDE_HIDDEN_FIELD_NAMES = new Set(['firstName', 'lastName'])

/** Fields never offered in the permissions matrix (structural / system / UI chrome). */
export const MATRIX_SKIP_FIELD_NAMES = new Set([
  'id',
  'createdAt',
  'updatedAt',
  'deletedAt',
  '_status',
  'collection',
  'email',
  'roles',
  'isActive',
  'identity',
  'authAccountInsights',
  'authAccountInsightsUi',
  'adminUserSessions',
  'avatar',
  'roleLabels',
  'provisioningStatus',
  'provisioningOperationId',
  'provisioningRequestHash',
  'salt',
  'hash',
  'loginAttempts',
  'lockUntil',
  'resetPasswordToken',
  'resetPasswordExpiration',
  'password',
  'users',
  'permissionsGlobalsUi',
  'userId',
  'authorizedRoleIds',
  'version',
  'activeUserId',
  'terminalReason',
  'inviteLink',
  'roleOptions',
  'rolesDisplay',
  'renewInvite',
  'expiresAt',
  'emailVerified',
  'twoFactorEnabled',
  'createdByUserId',
  'createdByLabel',
])
