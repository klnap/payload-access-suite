'use client'

import { useField, useFormInitializing } from '@payloadcms/ui'
import type { ReactNode } from 'react'
import type { PermissionsValue } from '../../../../core/permissions/shape'
import { useDocumentValidation } from '../../../../shared/ui/use-document-validation'
import { PermissionsValueProvider } from './use-permissions-field'

/** Role forms only: reads the `permissions` JSON field from Payload's form and feeds the matrices. */
export function PayloadPermissionsBridge({
  children,
  readOnly,
}: {
  children: ReactNode
  readOnly?: boolean
}) {
  useDocumentValidation()
  const { value, setValue } = useField<PermissionsValue>({ path: 'permissions' })
  const initializing = useFormInitializing()
  return (
    <PermissionsValueProvider
      disabled={initializing || readOnly}
      onChange={setValue}
      value={value ?? null}
    >
      {children}
    </PermissionsValueProvider>
  )
}
