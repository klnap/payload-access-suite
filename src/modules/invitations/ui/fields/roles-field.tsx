'use client'

import { FieldLabel, TextInput, useFormFields } from '@payloadcms/ui'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'

type RoleOption = { label: string; value: string }

/**
 * Role — native read-only text input showing role names. No chips or select affordances.
 * Options come from virtual `roleOptions` (afterRead); the stored value is unchanged.
 */
export function InvitationRolesField() {
  const { t } = useAccessSuiteTranslation()
  const roleIds = useFormFields(([fields]) => {
    const raw = fields.authorizedRoleIds?.value
    if (!Array.isArray(raw)) return [] as string[]
    return raw.map(String).filter(Boolean)
  })

  const options = useFormFields(([fields]) => {
    const raw = fields.roleOptions?.value
    if (!Array.isArray(raw)) return [] as RoleOption[]
    return raw
      .map((row) => {
        if (!row || typeof row !== 'object') return null
        const r = row as { label?: unknown; value?: unknown }
        if (r.value == null) return null
        return {
          label: String(r.label ?? r.value),
          value: String(r.value),
        }
      })
      .filter((o): o is RoleOption => o != null)
  })

  const names = (options.length > 0 ? options : roleIds.map((id) => ({ label: id, value: id })))
    .map((option) => option.label)
    .join(', ')

  return (
    <div className='field-type text w-full'>
      <FieldLabel label={t('accessSuite:rbac:fieldRole')} path='access-invite-role' />
      <TextInput
        onChange={() => {
          // read-only
        }}
        path='access-invite-role'
        readOnly
        value={names}
      />
    </div>
  )
}
