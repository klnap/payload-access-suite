import type { Config } from 'payload'

export type ModuleId =
  | 'account'
  | 'api-tokens'
  | 'auth'
  | 'bootstrap'
  | 'invitations'
  | 'rbac'
  | 'sessions'
  | 'users'

export interface Module {
  readonly id: ModuleId
  /** Hard activation requirements. Resource registration retains composition order. */
  readonly requires?: readonly ModuleId[]
  readonly collections?: Config['collections']
  readonly endpoints?: Config['endpoints']
  readonly views?: NonNullable<NonNullable<Config['admin']>['components']>['views']
}
