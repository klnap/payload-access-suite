import type { Block, Field, Payload, PayloadRequest } from 'payload'
import { managedUserFieldNames, topLevelFields } from '../collections/patch/compose-fields'

const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

/** A non-enumerable own key would be invisible to a copy: refuse it rather than drop it. */
function assertNoHiddenKeys(value: object, path: string): void {
  const hidden = Reflect.ownKeys(value).find(
    (key) => !Object.prototype.propertyIsEnumerable.call(value, key)
  )
  if (hidden !== undefined) {
    throw new Error(
      `data field "${path}${String(hidden)}" is not enumerable and cannot be supplied`
    )
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/**
 * Application data for a new user: a plain object whose own keys are top-level, stored, application-owned
 * fields of the users collection. Values are not checked here: Payload validates them natively when the
 * user is created, with the host's own validation, defaults and hooks.
 *
 * Anything Access Suite or Payload manages (identity, roles, activation, provisioning, sessions,
 * credentials, timestamps) is refused rather than ignored, so a conflicting value is always visible to the caller.
 */
export function applicationUserData(
  payload: Payload,
  usersSlug: string,
  data: unknown
): Record<string, unknown> {
  if (data === undefined) return {}
  if (!isPlainObject(data)) throw new Error('data must be a plain object of user fields')
  if (Object.getOwnPropertySymbols(data).length > 0)
    throw new Error('data must not use symbol keys')

  assertNoHiddenKeys(data, '')
  const snapshot = { ...data }
  if (Object.getOwnPropertySymbols(snapshot).length > 0)
    throw new Error('data must not use symbol keys')
  const managed = managedUserFieldNames(usersSlug)
  const fields = new Map(
    topLevelFields(payload.collections[usersSlug]?.config.fields ?? []).map((f) => [
      (f as { name: string }).name,
      f,
    ])
  )
  const clean: Record<string, unknown> = {}
  for (const key of Object.keys(snapshot)) {
    const field = fields.get(key)
    if (FORBIDDEN_KEYS.has(key) || managed.has(key)) {
      throw new Error(`data field "${key}" is managed by Access Suite and cannot be supplied`)
    }
    if (!field || field.type === 'ui' || (field as { virtual?: unknown }).virtual) {
      throw new Error(`data field "${key}" is not a stored application field of ${usersSlug}`)
    }
    Object.defineProperty(clean, key, {
      value: copyValue(payload, field, snapshot[key], key),
      enumerable: true,
      writable: true,
      configurable: true,
    })
  }
  return clean
}

type CreateAccess = (args: {
  req: PayloadRequest
  data: Record<string, unknown>
  siblingData: Record<string, unknown>
  doc: undefined
  id: undefined
}) => unknown

function createAccessOf(field: Field): CreateAccess | undefined {
  const access = (field as { access?: { create?: unknown } }).access?.create
  return typeof access === 'function' ? (access as CreateAccess) : undefined
}

function blockFieldsOf(payload: Payload, field: Field, blockType: unknown): Field[] {
  const f = field as { blocks?: Block[]; blockReferences?: Array<string | Block> }
  const candidates = [...(f.blocks ?? []), ...(f.blockReferences ?? [])]
  for (const candidate of candidates) {
    const block =
      typeof candidate === 'string'
        ? payload.config.blocks?.find((b) => b.slug === candidate)
        : candidate
    if (block && block.slug === blockType) return block.fields
  }
  return []
}

/** Row keys Payload itself adds: array rows carry an id; block rows also name their block. */
const ARRAY_ROW_KEYS: ReadonlySet<string> = new Set(['id'])
const BLOCK_ROW_KEYS: ReadonlySet<string> = new Set(['id', 'blockType', 'blockName'])

function rowFieldsOf(payload: Payload, field: Field, item: Record<string, unknown>): Field[] {
  return field.type === 'array' ? field.fields : blockFieldsOf(payload, field, item.blockType)
}

/** A copy of a group, named tab, array or blocks value, checked as it is copied (see `copyNested`). */
function copyValue(payload: Payload, field: Field, value: unknown, path: string): unknown {
  // The value must be the container its field is: a group holds a plain object, array and blocks hold an array.
  if (value != null) {
    if (field.type === 'group' && !isPlainObject(value)) {
      throw new Error(`data field "${path}" must be a plain object`)
    }
    if ((field.type === 'array' || field.type === 'blocks') && !Array.isArray(value)) {
      throw new Error(`data field "${path}" must be an array`)
    }
  }
  if (field.type === 'group' && isPlainObject(value)) {
    return copyNested(payload, field.fields, value, `${path}.`)
  }
  if ((field.type === 'array' || field.type === 'blocks') && Array.isArray(value)) {
    // Only the indices: extra, symbol, hidden or missing (sparse) entries would be lost or skipped by the copy.
    // The length is read once and each row once, into a fresh plain array: what is checked is what is stored.
    const length = value.length
    if (Reflect.ownKeys(value).length !== length + 1) {
      throw new Error(`data field "${path}" must be a plain array of rows`)
    }
    const rows: unknown[] = []
    for (let index = 0; index < length; index++) {
      if (!(index in value)) throw new Error(`data field "${path}" must be a plain array of rows`)
      const item: unknown = value[index]
      if (!isPlainObject(item)) {
        throw new Error(`data field "${path}.${index}" must be a plain object`)
      }
      assertNoHiddenKeys(item, `${path}.${index}.`)
      const snapshot = { ...item }
      rows.push(
        copyNested(
          payload,
          rowFieldsOf(payload, field, snapshot),
          snapshot,
          `${path}.${index}.`,
          field.type === 'blocks' ? BLOCK_ROW_KEYS : ARRAY_ROW_KEYS
        )
      )
    }
    // A row that grew the array while it was copied would be dropped: refuse instead.
    if (value.length !== length || Reflect.ownKeys(value).length !== length + 1) {
      throw new Error(`data field "${path}" must be a plain array of rows`)
    }
    return rows
  }
  return value
}

/**
 * A checked copy of a nested object. Nested values must name fields of the host's own schema, own keys only:
 * prototype-related and unknown keys inside groups, named tabs, array rows and blocks are refused at any
 * depth, never silently dropped. Each value is read once into a snapshot, and the copy is what gets stored,
 * so what was checked is exactly what is written.
 */
function copyNested(
  payload: Payload,
  fields: readonly Field[],
  value: Record<string, unknown>,
  path: string,
  rowKeys?: ReadonlySet<string>
): Record<string, unknown> {
  assertNoHiddenKeys(value, path)
  const snapshot = { ...value }
  if (Object.getOwnPropertySymbols(snapshot).length > 0) {
    throw new Error(`data field "${path.slice(0, -1) || 'the user'}" must not use symbol keys`)
  }
  const known = new Map(topLevelFields(fields).map((f) => [(f as { name: string }).name, f]))
  const copy: Record<string, unknown> = {}
  for (const key of Object.keys(snapshot)) {
    const field = known.get(key)
    if (field && (field.type === 'ui' || (field as { virtual?: unknown }).virtual)) {
      throw new Error(`data field "${path}${key}" is not a stored application field`)
    }
    if (FORBIDDEN_KEYS.has(key) || (!field && !rowKeys?.has(key))) {
      throw new Error(
        `data field "${path}${key}" is not a field of ${path.slice(0, -1) || 'the user'}`
      )
    }
    const nested = snapshot[key]
    // Row meta (`id`, `blockType`, `blockName`) is a scalar; Payload's form data may carry `null` for a missing name.
    if (!field && nested !== null && typeof nested !== 'string' && typeof nested !== 'number') {
      throw new Error(`data field "${path}${key}" must be a string or number`)
    }
    Object.defineProperty(copy, key, {
      value: field ? copyValue(payload, field, nested, `${path}${key}`) : nested,
      enumerable: true,
      writable: true,
      configurable: true,
    })
  }
  return copy
}

/**
 * Paths in `value` (a plain object of values for `fields`) that the request user may not create, by each
 * field's own native `access.create`, descending through groups, array rows and blocks (by `blockType`).
 * Payload would drop a denied nested value; here it is refused, so nothing denied can be stored for later.
 */
async function deniedPaths(
  req: PayloadRequest,
  fields: readonly Field[],
  value: Record<string, unknown>,
  root: Record<string, unknown>,
  prefix: string
): Promise<string[]> {
  const denied: string[] = []
  for (const field of topLevelFields(fields)) {
    const name = (field as { name: string }).name
    if (!Object.hasOwn(value, name)) continue
    const path = `${prefix}${name}`
    const access = createAccessOf(field)
    if (
      access &&
      (await access({ req, data: root, siblingData: value, doc: undefined, id: undefined })) !==
        true
    ) {
      denied.push(path)
      continue
    }
    const nested = value[name]
    if (field.type === 'group' && isPlainObject(nested)) {
      denied.push(...(await deniedPaths(req, field.fields, nested, root, `${path}.`)))
    } else if ((field.type === 'array' || field.type === 'blocks') && Array.isArray(nested)) {
      for (const [index, row] of nested.entries()) {
        if (!isPlainObject(row)) continue
        const rowFields =
          field.type === 'array' ? field.fields : blockFieldsOf(req.payload, field, row.blockType)
        denied.push(...(await deniedPaths(req, rowFields, row, root, `${path}.${index}.`)))
      }
    }
  }
  return denied
}

/**
 * Fields (as paths) the request user may not create, by the fields' own native `access.create`, which already
 * includes the role-matrix grant and the host's callback. For HTTP callers: the Server API is trusted and skips this.
 */
export async function deniedUserDataFields(
  req: PayloadRequest,
  usersSlug: string,
  data: Record<string, unknown>
): Promise<string[]> {
  return deniedPaths(req, req.payload.collections[usersSlug]?.config.fields ?? [], data, data, '')
}
