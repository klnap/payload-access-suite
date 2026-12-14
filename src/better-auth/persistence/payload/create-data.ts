import type { Payload } from 'payload'

type Row = Record<string, unknown>

export function stripOwnedId(payload: Payload, collection: string, data: Row): Row {
  const fields = payload.collections[collection as never]?.config.fields ?? []
  // Payload generates native IDs when explicit IDs are disabled or the default is serial.
  // Preserve the existing UUID path where the host accepts an explicit Auth Store ID.
  if (
    !payload.db.allowIDOnCreate ||
    payload.db.defaultIDType === 'number' ||
    fields.some(
      (field) => field && typeof field === 'object' && 'name' in field && field.name === 'id'
    )
  ) {
    const withoutId = { ...data }
    delete withoutId.id
    return withoutId
  }
  return data
}
