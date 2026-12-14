import { MATRIX_INCLUDE_HIDDEN_FIELD_NAMES, MATRIX_SKIP_FIELD_NAMES } from './matrix-constants'

export type FieldOp = 'create' | 'read' | 'update'
export type CollectionOp = 'create' | 'read' | 'update' | 'delete' | 'publish'
export type GlobalOp = 'read' | 'update' | 'publish'

type FieldPerms = Partial<Record<FieldOp, boolean>>
export type CollectionPerms = Partial<Record<CollectionOp, boolean>> & {
  fields?: Record<string, FieldPerms>
}
export type GlobalPerms = Partial<Record<GlobalOp, boolean>> & {
  fields?: Record<string, FieldPerms>
}

export type PermissionsValue = {
  collections?: Record<string, CollectionPerms>
  globals?: Record<string, GlobalPerms>
  /** Registered admin routes — key = stable id of a permission model (`definePermissionModel`). */
  register?: Record<string, RegisterPerms>
}

/** Default gate for custom admin models — more ops allowed via `permissions.register[id]`. */
export type RegisterPerms = Partial<Record<string, boolean>> & {
  fields?: Record<string, FieldPerms>
}

export type FieldPathEntry = {
  /** Dotted path — permissions JSON key. */
  path: string
  /** Human label, nested as `SEO > Title`. */
  label: string
  /** False when field is admin.readOnly — update checkbox stays off. */
  allowUpdate?: boolean
  /** Matrix columns for this row; default model `fieldOps`. */
  ops?: FieldOp[]
}

/** Payload field config shape accepted by `walkFieldPaths` / `collectionMatrixModel`. */
export type PayloadMatrixField = {
  name?: string
  type?: string
  label?: string | Record<string, string>
  virtual?: boolean
  access?: {
    create?: unknown
    read?: unknown
    update?: unknown
  }
  admin?: {
    hidden?: boolean
    readOnly?: boolean
    disabled?: boolean
    disable?: boolean
  }
  fields?: PayloadMatrixField[]
  tabs?: Array<{
    fields?: PayloadMatrixField[]
    name?: string
    label?: string | Record<string, string>
  }>
  blocks?: MatrixBlock[]
  blockReferences?: Array<string | MatrixBlock>
}

export type MatrixBlock = { slug?: string; fields?: PayloadMatrixField[] }

/** A block type is a structural segment, never a row index or a grant of its own. */
export function blockPath(parent: string, slug: string): string {
  return `${parent}.${slug.replaceAll('%', '%25').replaceAll('.', '%2E')}`
}

function accessDenied(v: unknown): boolean {
  return v === false
}

function shouldSkipMatrixField(f: PayloadMatrixField, inBlock: boolean): boolean {
  if (f.type === 'ui') return true
  if (
    f.name &&
    (inBlock ? f.name === 'id' || f.name === 'blockName' : MATRIX_SKIP_FIELD_NAMES.has(f.name))
  )
    return true
  if (f.admin?.hidden === true) {
    if (f.name && MATRIX_INCLUDE_HIDDEN_FIELD_NAMES.has(f.name)) return false
    return true
  }
  if (f.admin?.disable === true) return true
  if (accessDenied(f.access?.read)) return true
  return false
}

function fieldAllowUpdate(f: PayloadMatrixField): boolean {
  if (f.virtual) return false
  if (f.admin?.readOnly === true) return false
  if (f.admin?.disabled === true) return false
  if (accessDenied(f.access?.update)) return false
  return true
}

/** Matrix columns for a Payload field row (omit row when empty). */
function matrixFieldOpsForPayload(f: PayloadMatrixField): FieldOp[] {
  const allowUpdate = fieldAllowUpdate(f)
  if (!allowUpdate) return ['read']
  const ops: FieldOp[] = ['read']
  if (!accessDenied(f.access?.create)) ops.unshift('create')
  if (!accessDenied(f.access?.update)) ops.push('update')
  return ops
}

function matrixFieldEntry(
  path: string,
  label: string,
  f: PayloadMatrixField
): FieldPathEntry | null {
  const ops = matrixFieldOpsForPayload(f)
  if (ops.length === 0) return null
  const allowUpdate = fieldAllowUpdate(f)
  return { path, label: formatMatrixFieldLabel(label), allowUpdate, ops }
}

function pickLabel(v: string | Record<string, string> | undefined, fallback: string): string {
  if (typeof v === 'string' && v.trim()) return v
  if (v && typeof v === 'object') {
    const first = Object.values(v).find((x) => typeof x === 'string' && x.trim())
    if (typeof first === 'string') return first
  }
  return fallback
}

function humanizeName(name: string): string {
  const spaced = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim()
  if (!spaced) return name
  return spaced.replace(/\b\w/g, (c) => c.toUpperCase())
}

function joinLabel(prefix: string, part: string): string {
  return prefix ? `${prefix} > ${part}` : part
}

/** Strip host/CMS noise from admin labels — matrix shows field name only. */
export function formatMatrixFieldLabel(label: string): string {
  return label
    .replace(/\s*\(per locale\)\s*/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/** Matrix UI — single-line field title (no `Group > Field` breadcrumbs). */
export function matrixLeafFieldLabel(label: string): string {
  const cleaned = formatMatrixFieldLabel(label)
  const segments = cleaned
    .split(' > ')
    .map((s) => s.trim())
    .filter(Boolean)
  return segments.at(-1) ?? cleaned
}

export type MatrixFieldTreeNode = {
  id: string
  label: string
  entry?: FieldPathEntry
  children: MatrixFieldTreeNode[]
}

/** Produce both the editable rows and their visual nesting in one traversal. */
export function matrixFieldTree(
  source: PayloadMatrixField[] | undefined,
  blocks?: ReadonlyMap<string, MatrixBlock>
) {
  const fields: FieldPathEntry[] = []
  const seen = new Set<string>()
  const ancestors = new Set<MatrixBlock>()
  function visit(
    items: PayloadMatrixField[] | undefined,
    prefix: string,
    breadcrumb: string
  ): MatrixFieldTreeNode[] {
    const nodes: MatrixFieldTreeNode[] = []
    for (const field of items ?? []) {
      if (!field || typeof field !== 'object') continue
      if (
        !field.name &&
        (field.type === 'row' || field.type === 'collapsible' || field.type === 'group')
      ) {
        nodes.push(...visit(field.fields, prefix, breadcrumb))
        continue
      }
      if (shouldSkipMatrixField(field, ancestors.size > 0)) continue
      if (field.type === 'tabs') {
        for (const tab of field.tabs ?? []) {
          const path = tab.name ? fieldPath(prefix, tab.name) : prefix
          const label = pickLabel(tab.label, tab.name ? humanizeName(tab.name) : '')
          const children = visit(
            tab.fields,
            path,
            tab.name ? joinLabel(breadcrumb, label) : breadcrumb
          )
          if (children.length && label) {
            nodes.push({ id: `tab:${path}:${children[0]?.id}`, label, children })
          } else nodes.push(...children)
        }
        continue
      }
      if (!field.name) continue
      const path = fieldPath(prefix, field.name)
      if (seen.has(path)) continue
      const label = joinLabel(breadcrumb, pickLabel(field.label, humanizeName(field.name)))
      const entry = matrixFieldEntry(path, label, field)
      if (!entry) continue
      seen.add(path)
      fields.push(entry)
      const children: MatrixFieldTreeNode[] = []
      if (field.type === 'array' || field.type === 'group') {
        children.push(...visit(field.fields, path, label))
      } else if (field.type === 'blocks') {
        for (const ref of field.blockReferences ?? field.blocks ?? []) {
          const block = typeof ref === 'string' ? blocks?.get(ref) : ref
          if (!block?.slug) continue
          if (ancestors.has(block)) throw new Error(`Recursive block at ${path}: ${block.slug}`)
          const id = blockPath(path, block.slug)
          const blockLabel = humanizeName(block.slug)
          ancestors.add(block)
          const nested = visit(block.fields, id, joinLabel(label, blockLabel))
          ancestors.delete(block)
          if (nested.length) children.push({ id, label: blockLabel, children: nested })
        }
      }
      nodes.push({ id: path, label: entry.label, entry, children })
    }
    return nodes
  }
  const tree = visit(source, '', '')
  return { fields, tree }
}

export function fieldPath(prefix: string, name: string): string {
  return prefix ? `${prefix}.${name}` : name
}

export function walkFieldPaths(
  source: PayloadMatrixField[] | undefined,
  blocks?: ReadonlyMap<string, MatrixBlock>
) {
  return matrixFieldTree(source, blocks).fields
}

export function emptyPermissions(): PermissionsValue {
  return { collections: {}, globals: {}, register: {} }
}
