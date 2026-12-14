import type { Field } from 'payload'
import { i18n } from '../../../../shared/i18n/i18n-label'
import { PROVISIONING_HIDDEN } from './helpers'

// Better Auth's `user` model is this collection. Access Suite writes these through the adapter
// (`overrideAccess`); no API caller can set them.
export function ensureSystemFlagFields(fields: Field[]): Field[] {
  for (const name of ['emailVerified', 'twoFactorEnabled'] as const) {
    if (fields.some((f) => 'name' in f && f.name === name)) continue
    fields.push({
      name,
      type: 'checkbox',
      defaultValue: false,
      admin: { hidden: true, readOnly: true, disableListColumn: true, disableListFilter: true },
      access: { create: () => false, update: () => false },
    })
  }
  if (!fields.some((f) => 'name' in f && f.name === 'pasSessionGeneration')) {
    fields.push({
      name: 'pasSessionGeneration',
      type: 'text',
      admin: { hidden: true, readOnly: true, disableListColumn: true, disableListFilter: true },
      access: { read: () => false, create: () => false, update: () => false },
    })
  }
  return fields
}

export function ensureProvisioningFields(fields: Field[]): Field[] {
  const hasProv = fields.some((f) => 'name' in f && f.name === 'provisioningStatus')
  const hasOpId = fields.some((f) => 'name' in f && f.name === 'provisioningOperationId')
  const hasHash = fields.some((f) => 'name' in f && f.name === 'provisioningRequestHash')
  if (!hasProv) {
    fields.push({
      name: 'provisioningStatus',
      type: 'select',
      defaultValue: 'none',
      options: [
        { label: i18n('accessSuite:rbac:provisioningStatusNone'), value: 'none' },
        { label: i18n('accessSuite:rbac:provisioningStatusProvisioning'), value: 'provisioning' },
        { label: i18n('accessSuite:rbac:provisioningStatusDeleting'), value: 'deleting' },
      ],
      admin: { ...PROVISIONING_HIDDEN },
      access: {
        create: () => false,
        update: () => false,
      },
    })
  }
  if (!hasOpId) {
    fields.push({
      name: 'provisioningOperationId',
      type: 'text',
      unique: true,
      index: true,
      admin: { ...PROVISIONING_HIDDEN },
      access: {
        create: () => false,
        update: () => false,
      },
    })
  }
  if (!hasHash) {
    fields.push({
      name: 'provisioningRequestHash',
      type: 'text',
      admin: { ...PROVISIONING_HIDDEN },
      access: {
        create: () => false,
        update: () => false,
      },
    })
  }
  return fields
}
