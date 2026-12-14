'use client'

import { authMatrixSlugs } from '../../../../core/permissions/matrix-constants'
import {
  type CollectionOp,
  type FieldOp,
  matrixFieldTree,
} from '../../../../core/permissions/shape'
import { opAllowed } from '../../../../core/permissions/subset'
import {
  COLLECTION_MATRIX_FIELD_OPS,
  collectionEntityMatrixOps,
} from '../../../../core/rbac/collection-matrix-model'
import { fieldMatrixOps } from '../../../../core/rbac/register-model'
import {
  isPayloadSystemEntity,
  type MatrixEntityLabelSource,
  matrixCollectionLabel,
  pickLocalizedLabel,
} from '../../domain/matrix/matrix-entity-labels'
import {
  createModelMatrixHandlers,
  matrixSelectionState,
} from '../../domain/matrix/matrix-model-handlers'
import type { CallerCeiling } from '../hooks/use-caller-ceiling'
import { FieldPermissionsBlock, MatrixEntityRow, usePermissionsField } from './matrix-ui'

export type ModelsMatrixMode = 'content' | 'auth'

export function visibleModels(
  entities: MatrixEntityLabelSource[],
  mode: ModelsMatrixMode,
  usersSlug = 'users'
): MatrixEntityLabelSource[] {
  const authSlugs = authMatrixSlugs(usersSlug)
  return entities.filter((c) => {
    if (!c.slug || isPayloadSystemEntity(c)) return false
    const isAuth = authSlugs.has(c.slug)
    return mode === 'auth' ? isAuth : !isAuth
  })
}

const FIELD_OPS: FieldOp[] = [...COLLECTION_MATRIX_FIELD_OPS]

/** Collection rows for a matrix frame; `frameOps` are the frame's op columns. */
export function CollectionMatrixRows({
  collections,
  frameOps,
  badge,
  title,
  ceiling,
}: {
  collections: MatrixEntityLabelSource[]
  ceiling: CallerCeiling
  frameOps: string[]
  badge?: string
  /** Resolved row title; omitted → Payload's plural label. */
  title?: string | Record<string, string>
}) {
  const { perms, patch } = usePermissionsField()
  return collections.map((col) => {
    const entityOps = collectionEntityMatrixOps(col)
    const row = perms.collections?.[col.slug] ?? {}
    const { fields, tree } = matrixFieldTree(col.fields as never)
    const can = (op: CollectionOp) => opAllowed(ceiling, 'collections', col.slug, op)
    const selection = matrixSelectionState([
      ...entityOps.filter(can).map((op) => Boolean(row[op])),
      ...fields.flatMap((field) =>
        fieldMatrixOps(field, FIELD_OPS)
          .filter((op) => entityOps.includes(op as CollectionOp) && can(op as CollectionOp))
          .map((op) => Boolean(row.fields?.[field.path]?.[op]))
      ),
    ])
    const { setOp, setAll, setField, setFieldAll } = createModelMatrixHandlers({
      perms,
      patch,
      bucket: 'collections',
      slug: col.slug,
      row,
      entityOps,
      fieldOps: FIELD_OPS,
      fields,
      can,
    })

    return (
      <MatrixEntityRow
        allOn={selection.checked}
        allPartial={selection.partial}
        columns={frameOps}
        key={col.slug}
        badge={badge}
        label={
          title
            ? (pickLocalizedLabel(title) ?? matrixCollectionLabel(col))
            : matrixCollectionLabel(col)
        }
        opAllowed={(op) => can(op as CollectionOp)}
        opChecked={(op) => Boolean(row[op as CollectionOp])}
        ops={entityOps}
        onToggleAll={setAll}
        onToggleOp={(op, on) => setOp(op as CollectionOp, on)}
        slug={col.slug}
      >
        <FieldPermissionsBlock
          columns={frameOps}
          tree={tree}
          fieldOpAllowed={(fp, op) => {
            if (!can(op as CollectionOp)) return false
            const meta = fields.find((f) => f.path === fp)
            if (!meta) return false
            return fieldMatrixOps(meta, FIELD_OPS).includes(op as FieldOp)
          }}
          fields={fields}
          opChecked={(fp, op) =>
            row.fields?.[fp]?.[op as FieldOp] ?? row[op as CollectionOp] === true
          }
          ops={FIELD_OPS}
          prefix={col.slug}
          onToggleFieldAll={setFieldAll}
          onToggleFieldOp={(fp, op, on) => setField(fp, op as FieldOp, on)}
        />
      </MatrixEntityRow>
    )
  })
}
