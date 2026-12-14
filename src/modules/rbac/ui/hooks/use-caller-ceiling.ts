'use client'

import { useAuth } from '@payloadcms/ui'
import { effectiveIsSuperAdmin, effectivePermissions, type RolePermissions } from '../../access/can'

export type CallerCeiling = RolePermissions | 'super-admin' | null

export function useCallerCeiling(): CallerCeiling {
  const { user } = useAuth()
  if (effectiveIsSuperAdmin(user)) return 'super-admin'
  return effectivePermissions(user)
}
