/** Narrow transaction-scoped lock keys used by Access Suite's PostgreSQL lifecycle guards. */
export type AdvisoryLock =
  | { kind: 'EMAIL_PROVISION_GUARD'; email: string }
  | { kind: 'USER_LIFECYCLE_GUARD'; userId: string }
  | { kind: 'ROLE_GUARD'; roleId: string }
  | { kind: 'SUPER_ADMIN_GUARD' }
  | { kind: 'BOOTSTRAP_GUARD' }
  | { kind: 'PROVISIONING_OPERATION_GUARD'; operationId: string }
