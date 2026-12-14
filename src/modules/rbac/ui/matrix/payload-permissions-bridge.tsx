'use client'

import { useField, useFormInitializing } from '@payloadcms/ui'
import type { ReactNode } from 'react'
import type { PermissionsValue } from '../../../../core/permissions/shape'
import { PermissionsValueProvider } from './use-permissions-field'

/** Role forms only: reads the `permissions` JSON field from Payload's form and feeds the matrices. */
export function PayloadPermissionsBridge({ children }: { children: ReactNode }) {
  const { value, setValue } = useField<PermissionsValue>({ path: 'permissions' })
  const initializing = useFormInitializing()
  return (
    <PermissionsValueProvider disabled={initializing} onChange={setValue} value={value ?? null}>
      {children}
    </PermissionsValueProvider>
  )
}
