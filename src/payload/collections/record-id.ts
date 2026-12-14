import type { Payload } from 'payload'

/** Resolve the canonical native ID before any record lookup, comparison or lock key is built. */
export function nativeRecordId(
  payload: Payload,
  collection: string,
  id: string | number
): string | number {
  const custom = payload.collections[collection]?.customIDType
  if ((custom ?? payload.db.defaultIDType) === 'number') {
    const number = typeof id === 'number' ? id : Number(id)
    if (
      Number.isFinite(number) &&
      (!Number.isInteger(number) || Number.isSafeInteger(number)) &&
      (custom || Number.isSafeInteger(number)) &&
      number !== 0 &&
      String(number) === String(id)
    ) {
      return number
    }
    throw new Error('Invalid numeric Payload record ID')
  }
  if (typeof id !== 'string' || id.trim() === '') {
    throw new Error('Invalid text Payload record ID')
  }
  // PostgreSQL uuid also accepts uppercase, braces and omitted hyphens. Only the canonical
  // dashed representation is accepted here so equivalent spellings cannot use different locks.
  if (!custom && payload.db.defaultIDType === 'text') {
    if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id)) {
      throw new Error('Invalid UUID Payload record ID')
    }
    return id.toLowerCase()
  }
  return id
}
