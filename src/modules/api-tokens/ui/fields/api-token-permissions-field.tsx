'use client'

import { useField, useForm, useFormInitializing } from '@payloadcms/ui'
import { useEffect } from 'react'
import type { PermissionsValue } from '../../../../core/permissions/shape'
import { readMatrixProps } from '../../../../core/rbac/matrix-config'
import { useDocumentValidation } from '../../../../shared/ui/use-document-validation'
import { PermissionsMatrix, PermissionsValueProvider } from '../../../rbac/ui/index'

/** API token grants: the same categorized matrix as Roles, limited by the caller's ceiling. */
export function ApiTokenPermissionsField(props: {
  readOnly?: boolean
  field?: { admin?: { custom?: unknown } }
}) {
  useDocumentValidation()
  const initializing = useFormInitializing()
  const { formRef } = useForm()
  const { value: status } = useField<string>({ path: 'status' })
  const inactive = status === 'revoked' || status === 'expired'
  useEffect(() => {
    // Payload's form disabled flag blocks submission only. Keep the metadata selectable for copying.
    if (!inactive || initializing || !formRef.current) return
    const fields = formRef.current.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      'input[name="name"]:not([readonly]), textarea[name="description"]:not([readonly])'
    )
    for (const field of fields) field.readOnly = true
    return () => {
      for (const field of fields) field.readOnly = false
    }
  }, [inactive, initializing, formRef])
  const { initialValue, setValue, value } = useField<PermissionsValue>({
    path: 'permissions',
  })
  const matrix = readMatrixProps(props.field?.admin?.custom)

  return (
    <PermissionsValueProvider
      disabled={initializing || inactive || props.readOnly}
      onChange={(next) => setValue(next)}
      value={value ?? initialValue}
    >
      <PermissionsMatrix
        categories={matrix.categories}
        items={matrix.items}
        excludedResources={matrix.excludedResources}
        overrides={matrix.overrides}
      />
    </PermissionsValueProvider>
  )
}
