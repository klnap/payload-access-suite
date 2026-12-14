'use client'

import { FieldError, useField, useFormInitializing } from '@payloadcms/ui'
import type { PermissionsValue } from '../../../../core/permissions/shape'
import { readMatrixProps } from '../../../../core/rbac/matrix-config'
import { PermissionsMatrix, PermissionsValueProvider } from '../../../rbac/ui/index'

/** API token grants: the same categorized matrix as Roles, limited by the caller's ceiling. */
export function ApiTokenPermissionsField(props: { field?: { admin?: { custom?: unknown } } }) {
  const initializing = useFormInitializing()
  const { errorMessage, initialValue, setValue, showError, value } = useField<PermissionsValue>({
    path: 'permissions',
  })
  const matrix = readMatrixProps(props.field?.admin?.custom)

  return (
    <div>
      <div>
        <PermissionsValueProvider
          disabled={initializing}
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
      </div>
      {showError && errorMessage ? <FieldError message={errorMessage} path='permissions' /> : null}
    </div>
  )
}
