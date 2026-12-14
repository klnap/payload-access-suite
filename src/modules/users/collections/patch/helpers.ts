import type { CollectionConfig, Field } from 'payload'

export const PROVISIONING_HIDDEN = {
  readOnly: true,
  hidden: true,
  disableListColumn: true,
  disableListFilter: true,
} as const

export const USERS_LIST_COLUMNS = new Set([
  'avatar',
  'email',
  'firstName',
  'lastName',
  'isActive',
  'roleLabels',
  'updatedAt',
])
export const ROLE_CEILING_PAGE_SIZE = 500
export const ROLE_CEILING_MAX_PAGES = 20

type CollectionHooks = NonNullable<CollectionConfig['hooks']>
export type BeforeChangeHook = NonNullable<CollectionHooks['beforeChange']>[number]
export type AfterChangeHook = NonNullable<CollectionHooks['afterChange']>[number]
export type BeforeDeleteHook = NonNullable<CollectionHooks['beforeDelete']>[number]
export type AfterMeHook = NonNullable<CollectionHooks['afterMe']>[number]
export type MeHook = NonNullable<CollectionHooks['me']>[number]

export function toHookList<T>(hook: T | T[] | undefined): T[] {
  return Array.isArray(hook) ? hook : hook ? [hook] : []
}

export function hideProvisioningAdmin(field: Field): Field {
  if (!('name' in field)) return field
  if (
    field.name !== 'provisioningStatus' &&
    field.name !== 'provisioningOperationId' &&
    field.name !== 'provisioningRequestHash'
  ) {
    return field
  }
  return {
    ...field,
    admin: { ...(field.admin ?? {}), ...PROVISIONING_HIDDEN },
  } as Field
}

export function roleIdsOf(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((value) => {
    if (value == null) return []
    if (typeof value === 'string' || typeof value === 'number') return [String(value)]
    if (typeof value === 'object' && 'id' in value && value.id != null) {
      return [String(value.id)]
    }
    return []
  })
}
