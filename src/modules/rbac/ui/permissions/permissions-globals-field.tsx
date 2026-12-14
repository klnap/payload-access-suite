'use client'

import { type FieldOp, type GlobalOp, matrixFieldTree } from '../../../../core/permissions/shape'
import {
  GLOBAL_MATRIX_FIELD_OPS,
  globalEntityGrantsFieldOp,
  globalEntityMatrixOps,
  globalMatrixOpAllowed,
} from '../../../../core/rbac/global-matrix-model'
import { fieldMatrixOps } from '../../../../core/rbac/register-model'
import {
  type MatrixEntityLabelSource,
  matrixEntityLabel,
  pickLocalizedLabel,
} from '../../domain/matrix/matrix-entity-labels'
import {
  createModelMatrixHandlers,
  matrixSelectionState,
} from '../../domain/matrix/matrix-model-handlers'
import type { CallerCeiling } from '../hooks/use-caller-ceiling'
import { FieldPermissionsBlock, MatrixEntityRow, usePermissionsField } from '../matrix/matrix-ui'

const GLOBAL_FIELD_OPS: FieldOp[] = [...GLOBAL_MATRIX_FIELD_OPS]

/** Globals the caller may see in the role matrix. */

/** Global rows for a matrix frame; `frameOps` are the frame's op columns. */
export function GlobalMatrixRows({
  globals,
  frameOps,
  badge,
  title,
  ceiling,
}: {
  globals: MatrixEntityLabelSource[]
  ceiling: CallerCeiling
  frameOps: string[]
  badge?: string
  /** Resolved row title; omitted → the global's label. */
  title?: string | Record<string, string>
}) {
  const { perms, patch } = usePermissionsField()
  return globals.map((g) => {
    const entityOps = globalEntityMatrixOps(g)
    const row = perms.globals?.[g.slug] ?? {}
    const { fields, tree } = matrixFieldTree(g.fields as never)
    const can = (op: GlobalOp) => globalMatrixOpAllowed(ceiling, g.slug, op)
    const fieldCan = (op: FieldOp) => (op === 'read' ? can('read') : can('update'))
    const selection = matrixSelectionState([
      ...entityOps.filter(can).map((op) => row[op] === true),
      ...fields.flatMap((field) =>
        fieldMatrixOps(field, GLOBAL_FIELD_OPS)
          .filter(fieldCan)
          .map((op) => Boolean(row.fields?.[field.path]?.[op]))
      ),
    ])
    const { setOp, setAll, setField, setFieldAll } = createModelMatrixHandlers({
      perms,
      patch,
      bucket: 'globals',
      slug: g.slug,
      row,
      entityOps,
      fieldOps: GLOBAL_FIELD_OPS,
      fields,
      can,
      canField: fieldCan,
      fieldParentOperation: (op) => (op === 'read' ? 'read' : 'update'),
    })

    return (
      <MatrixEntityRow
        allOn={selection.checked}
        allPartial={selection.partial}
        badge={badge}
        columns={frameOps}
        key={g.slug}
        label={title ? (pickLocalizedLabel(title) ?? matrixEntityLabel(g)) : matrixEntityLabel(g)}
        opAllowed={(op) => can(op as GlobalOp)}
        opChecked={(op) => Boolean(row[op as GlobalOp])}
        ops={entityOps}
        onToggleAll={setAll}
        onToggleOp={(op, on) => setOp(op as GlobalOp, on)}
        slug={g.slug}
      >
        <FieldPermissionsBlock
          columns={frameOps}
          tree={tree}
          fieldOpAllowed={(fp, op) => {
            if (op === 'read' && !can('read')) return false
            if ((op === 'create' || op === 'update') && !can('update')) return false
            const meta = fields.find((f) => f.path === fp)
            if (!meta) return false
            return fieldMatrixOps(meta, GLOBAL_FIELD_OPS).includes(op as FieldOp)
          }}
          fields={fields}
          opChecked={(fp, op) =>
            row.fields?.[fp]?.[op as FieldOp] ?? globalEntityGrantsFieldOp(row, op as FieldOp)
          }
          ops={GLOBAL_FIELD_OPS}
          prefix={g.slug}
          onToggleFieldAll={setFieldAll}
          onToggleFieldOp={(fp, op, on) => setField(fp, op as FieldOp, on)}
        />
      </MatrixEntityRow>
    )
  })
}
