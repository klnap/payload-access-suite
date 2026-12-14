import type {
  CollectionPerms,
  FieldOp,
  FieldPathEntry,
  GlobalPerms,
  PermissionsValue,
  RegisterPerms,
} from '../../../../core/permissions/shape'
import { fieldMatrixOps } from '../../../../core/rbac/register-model'
import { isDescendantFieldPath, parentFieldPath } from './matrix-field-tree'

type ModelBucket = 'collections' | 'globals' | 'register'
type ModelRow = CollectionPerms | GlobalPerms | RegisterPerms

export type ModelMatrixHandlers<TOp extends string> = {
  setOp: (op: TOp, on: boolean) => void
  setAll: (on: boolean) => void
  setField: (fp: string, op: FieldOp, on: boolean) => void
  setFieldAll: (fp: string, on: boolean) => void
}

export function matrixSelectionState(values: readonly boolean[]) {
  const selected = values.filter(Boolean).length
  return {
    checked: values.length > 0 && selected === values.length,
    partial: selected > 0 && selected < values.length,
  }
}

export function createModelMatrixHandlers<TOp extends string>({
  perms,
  patch,
  bucket,
  slug,
  row,
  entityOps,
  fieldOps,
  fields,
  can,
  canField = (op) => can(op as TOp),
  fieldParentOperation = (op) => op as TOp,
}: {
  perms: PermissionsValue
  patch: (next: PermissionsValue) => void
  bucket: ModelBucket
  slug: string
  row: ModelRow
  entityOps: readonly TOp[]
  fieldOps: readonly FieldOp[]
  fields: FieldPathEntry[]
  can: (op: TOp) => boolean
  canField?: (op: FieldOp) => boolean
  fieldParentOperation?: (op: FieldOp) => TOp
}): ModelMatrixHandlers<TOp> {
  const opsForField = (fp: string): FieldOp[] =>
    fieldMatrixOps(fields.find((f) => f.path === fp) ?? { path: fp, label: fp }, fieldOps)

  const writeRow = (next: ModelRow) => {
    if (bucket === 'register') {
      const cur = { ...(perms.register ?? {}) }
      cur[slug] = next as RegisterPerms
      patch({ ...perms, register: cur })
      return
    }
    const cur = { ...(perms[bucket] ?? {}) }
    cur[slug] = next as CollectionPerms & GlobalPerms
    patch({ ...perms, [bucket]: cur })
  }

  // Collection-level toggle. It carries the same operation to every applicable descendant field, but only
  // within the caller's ceiling: grants the caller cannot manage are left as they are. Other operations
  // are never touched.
  const setOp = (op: TOp, on: boolean) => {
    if (!can(op)) return
    const next: ModelRow = { ...(row ?? {}) }
    next[op as keyof ModelRow] = on as never
    if (fieldOps.includes(op as FieldOp)) {
      const f = { ...(next.fields ?? {}) }
      for (const field of fields) {
        const { path: fp, allowUpdate } = field
        if (!opsForField(fp).includes(op as FieldOp)) continue
        if (op === 'update' && allowUpdate === false) continue
        if (!canField(op as FieldOp)) continue
        f[fp] = { ...(f[fp] ?? {}), [op as FieldOp]: on }
      }
      next.fields = f
    }
    writeRow(next)
  }

  const setAll = (on: boolean) => {
    const next: ModelRow = { ...(row ?? {}) }
    for (const op of entityOps) {
      if (!can(op)) continue
      next[op as keyof ModelRow] = (on && can(op)) as never
    }
    const f: NonNullable<ModelRow['fields']> = { ...(next.fields ?? {}) }
    const orderedFields = [...fields].sort(
      (a, b) => a.path.split('.').length - b.path.split('.').length
    )
    for (const field of orderedFields) {
      const { path: fp, allowUpdate } = field
      const fr = { ...(f[fp] ?? {}) }
      for (const op of opsForField(fp)) {
        if (!canField(op) || (op === 'update' && allowUpdate === false)) continue
        fr[op] = Boolean(on && next[fieldParentOperation(op) as keyof ModelRow] === true)
      }
      f[fp] = fr
    }
    next.fields = f
    writeRow(next)
  }

  // Structural access: reaching a granted descendant needs its ancestors to be reachable. An explicit
  // `false` on an ancestor is lifted back to "inherit". No ancestor gains a grant of its own, and
  // siblings are untouched.
  const liftAncestorDenials = (f: NonNullable<ModelRow['fields']>, fp: string, op: FieldOp) => {
    let parent = parentFieldPath(fp)
    while (parent) {
      if (f[parent]?.[op] === false) {
        const cleared = { ...(f[parent] ?? {}) }
        delete cleared[op]
        f[parent] = cleared
      }
      parent = parentFieldPath(parent)
    }
  }

  // Each checkbox is independent: unchecking a parent keeps explicit descendant grants.
  const setField = (fp: string, op: FieldOp, on: boolean) => {
    if (!opsForField(fp).includes(op)) return
    if (!canField(op)) return
    const fieldMeta = fields.find((f) => f.path === fp)
    if (on && op === 'update' && fieldMeta?.allowUpdate === false) return
    const next: ModelRow = { ...(row ?? {}) }
    const f = { ...(next.fields ?? {}) }
    if (on) liftAncestorDenials(f, fp, op)
    f[fp] = { ...(f[fp] ?? {}), [op]: on }
    next.fields = f
    writeRow(next)
  }

  // Group checkbox: applies to the field and its subtree only.
  const setFieldAll = (fp: string, on: boolean) => {
    const next: ModelRow = { ...(row ?? {}) }
    const f = { ...(next.fields ?? {}) }
    const subtree = fields
      .filter((field) => field.path === fp || isDescendantFieldPath(field.path, fp))
      .sort((a, b) => a.path.split('.').length - b.path.split('.').length)
    if (on) {
      for (const op of opsForField(fp)) {
        if (canField(op)) liftAncestorDenials(f, fp, op)
      }
    }

    for (const field of subtree) {
      const { path, allowUpdate } = field
      const fr = { ...(f[path] ?? {}) }
      for (const op of opsForField(path)) {
        if (!canField(op)) continue
        if (op === 'update' && allowUpdate === false) continue
        fr[op] = on
      }
      f[path] = fr
    }
    next.fields = f
    writeRow(next)
  }

  return { setOp, setAll, setField, setFieldAll }
}
