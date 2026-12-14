import { AsyncLocalStorage } from 'node:async_hooks'

/** Closed discriminated union — no open index. HTTP body markers MUST be ignored. */
export type InternalOperation =
  | {
      kind: 'ROLE_PERMISSIONS_UPDATE'
      model: 'roles'
      targetId: string
      fields: readonly ['permissions']
    }
  | { kind: 'ROLE_DELETE'; model: 'roles'; targetId: string; fields: readonly [] }
  | {
      kind: 'ROLE_CREATE'
      model: 'roles'
      targetId: string
      fields: readonly string[]
    }
  | {
      kind: 'USER_ROLES_UPDATE'
      model: 'users'
      targetId: string
      fields: readonly ['roles']
    }
  | {
      kind: 'USER_ACTIVE_UPDATE'
      model: 'users'
      targetId: string
      fields: readonly ['isActive']
    }
  | {
      kind: 'USER_CREATE'
      model: 'users'
      targetId?: string
      fields: readonly string[]
      provisioningOperationId?: string
      bootstrapSuperAdmin?: true
    }
  | {
      kind: 'USER_PROVISIONING_UPDATE'
      model: 'users'
      targetId: string
      fields: readonly ['isActive', 'provisioningStatus']
    }
  | {
      kind: 'USER_PROVISIONING_FINALIZE'
      model: 'users'
      targetId: string
      fields: readonly ['roles', 'isActive', 'provisioningStatus']
    }
  | { kind: 'USER_DELETE'; model: 'users'; targetId: string; fields: readonly [] }
  | {
      kind: 'USER_PROFILE_UPDATE'
      model: 'users'
      targetId: string
      fields: readonly string[]
    }
  | {
      kind: 'INVITATION_ISSUE'
      model: 'invitations'
      targetId: string
      fields: readonly string[]
    }
  | {
      kind: 'INVITATION_RESEND'
      model: 'invitations'
      targetId: string
      fields: readonly string[]
    }
  | {
      kind: 'INVITATION_ACCEPT_PROVISION'
      model: 'invitations'
      targetId: string
      fields: readonly string[]
      userId?: string
      provisioningOperationId?: string
    }
  | {
      kind: 'INVITATION_REVOKE'
      model: 'invitations'
      targetId: string
      fields: readonly string[]
    }
  | {
      kind: 'INVITATION_EXPIRE'
      model: 'invitations'
      targetId: string
      fields: readonly string[]
    }
  | {
      kind: 'INVITATION_ROLES_UPDATE'
      model: 'invitations'
      targetId: string
      fields: readonly ['authorizedRoleIds']
    }
  | {
      kind: 'PUBLISH'
      model: string
      targetId: string
      fields: readonly string[]
    }
  | { kind: 'RECONCILE_REPAIR'; model?: string; targetId?: string }
  | { kind: 'BOOTSTRAP'; userId?: string; provisioningOperationId?: string }
  | {
      kind: 'SET_PASSWORD'
      userId: string
      provisioningOperationId?: string
    }
  | {
      kind: 'SET_PASSWORD_EMAIL'
      userId: string
    }
  | {
      kind: 'CHANGE_PASSWORD'
      userId: string
    }
  | { kind: 'GENERIC_RESET'; userId?: string }
  | { kind: 'CREDENTIAL_COMPENSATION'; userId?: string }

export type InternalOperationKind = InternalOperation['kind']

type AlsGlobal = typeof globalThis & {
  __pasOperationAls?: AsyncLocalStorage<InternalOperation>
}

/**
 * Process-wide ALS — Turbopack/HMR can re-eval this module; a fresh
 * AsyncLocalStorage would make hooks see empty store (User.create stock DENY).
 */
const g = globalThis as AlsGlobal
if (g.__pasOperationAls === undefined) {
  g.__pasOperationAls = new AsyncLocalStorage<InternalOperation>()
}
/** Private — never export from package public API */
const PAS_OPERATION = g.__pasOperationAls

export function getInternalOperation(): InternalOperation | undefined {
  return PAS_OPERATION.getStore()
}

/** Payload local API `context` key — survives when ALS is lost across Turbopack chunks. */
const PAS_OP_CONTEXT_KEY = 'pasOp' as const

/** ALS first; fall back to req.context from payload.create/update options. */
export function resolveInternalOperationKind(
  context?: Record<string, unknown> | null
): InternalOperationKind | undefined {
  const fromAls = getInternalOperation()?.kind
  if (fromAls) return fromAls
  const fromCtx = context?.[PAS_OP_CONTEXT_KEY]
  return typeof fromCtx === 'string' ? (fromCtx as InternalOperationKind) : undefined
}

export function runWithInternalOperation<T>(
  op: InternalOperation,
  fn: () => Promise<T>
): Promise<T> {
  return PAS_OPERATION.run(op, fn)
}
