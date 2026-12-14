'use client'

import type { FieldOp } from '../../../../core/permissions/shape'
import { entityHasAnyOp, opAllowed } from '../../../../core/permissions/subset'
import {
  fieldMatrixOps,
  type NormalizedRbacRegisterItem,
} from '../../../../core/rbac/register-model'
import { pickLocalizedLabel } from '../../domain/matrix/matrix-entity-labels'
import {
  createModelMatrixHandlers,
  matrixSelectionState,
} from '../../domain/matrix/matrix-model-handlers'
import type { CallerCeiling } from '../hooks/use-caller-ceiling'
import { FieldPermissionsBlock, MatrixEntityRow, usePermissionsField } from '../matrix/matrix-ui'

/** Custom permission models as rows of the shared matrix frame. `frameOps` are the frame's op columns. */
export function RegisterMatrixRows({
  items,
  frameOps,
  badge,
  title,
  ceiling,
}: {
  items: NormalizedRbacRegisterItem[]
  ceiling: CallerCeiling
  frameOps: string[]
  badge?: string
  /** Resolved row title; omitted → the model's label. */
  title?: string | Record<string, string>
}) {
  const { perms, patch } = usePermissionsField()
  return items.map((item) => {
    const row = perms.register?.[item.id] ?? {}
    const can = (op: string) => opAllowed(ceiling, 'register', item.id, op)
    const selection = matrixSelectionState([
      ...item.ops.filter(can).map((op) => row[op] === true),
      ...item.fields.flatMap((field) =>
        fieldMatrixOps(field, item.fieldOps)
          .filter((op) => item.ops.includes(op) && can(op))
          .map((op) => Boolean(row.fields?.[field.path]?.[op]))
      ),
    ])
    const { setOp, setAll, setField, setFieldAll } = createModelMatrixHandlers({
      perms,
      patch,
      bucket: 'register',
      slug: item.id,
      row,
      entityOps: item.ops,
      fieldOps: item.fieldOps,
      fields: item.fields,
      can,
    })

    return (
      <MatrixEntityRow
        allOn={selection.checked}
        allPartial={selection.partial}
        badge={badge}
        columns={frameOps}
        key={item.id}
        label={title ? (pickLocalizedLabel(title) ?? item.label) : item.label}
        opAllowed={can}
        opChecked={(op) => Boolean(row[op])}
        ops={[...item.ops]}
        onToggleAll={setAll}
        onToggleOp={setOp}
        slug={item.id}
      >
        {item.fields.length > 0 ? (
          <FieldPermissionsBlock
            columns={frameOps}
            fieldOpAllowed={(fp, op) => {
              if (!can(op)) return false
              const meta = item.fields.find((f) => f.path === fp)
              if (!meta) return false
              if (op === 'update' && meta.allowUpdate === false) return false
              return fieldMatrixOps(meta, item.fieldOps).includes(op as FieldOp)
            }}
            fields={item.fields}
            opChecked={(fp, op) => Boolean(row.fields?.[fp]?.[op as FieldOp])}
            ops={[...item.fieldOps]}
            prefix={item.id}
            onToggleFieldAll={setFieldAll}
            onToggleFieldOp={(fp, op, on) => setField(fp, op as FieldOp, on)}
          />
        ) : null}
      </MatrixEntityRow>
    )
  })
}

/** Visible-to-caller check for a custom model row (SuperAdmin sees everything). */
export function registerItemVisible(
  ceiling: CallerCeiling,
  item: NormalizedRbacRegisterItem
): boolean {
  if (ceiling === 'super-admin') return true
  return entityHasAnyOp(ceiling?.register?.[item.id])
}
