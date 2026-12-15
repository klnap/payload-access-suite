'use client'

import { CheckboxInput, ChevronIcon } from '@payloadcms/ui'
import { type ReactNode, useId, useState } from 'react'
import { tv } from 'tailwind-variants'

import {
  type FieldPathEntry,
  type MatrixFieldTreeNode,
  matrixLeafFieldLabel,
} from '../../../../core/permissions/shape'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { matrixSelectionState } from '../../domain/matrix/matrix-model-handlers'
import { MatrixRow } from './matrix-grid'
import {
  MATRIX_TREE_INDENT_PX,
  matrixEmpty,
  matrixLabelCell,
  matrixLeadCell,
  matrixOpColClasses,
} from './matrix-tw'
import { usePermissionsField } from './use-permissions-field'

const componentStyles = tv({
  slots: {
    entityBadge: [
      'inline-flex shrink-0 items-center rounded-[var(--style-radius-s)] border border-[var(--theme-elevation-150)]',
      'px-[5px] py-px text-[9px] font-normal uppercase leading-[12px]',
      'ms-[8px] text-[var(--theme-elevation-700)]',
    ],
    opCheckbox: ['flex shrink-0 items-center justify-center leading-none'],
    matrixFieldLabel: [
      'row-label block min-w-0 overflow-visible text-[14px] font-normal leading-[22px] text-clip whitespace-normal',
      'text-[var(--theme-text)] [overflow-wrap:anywhere] break-words',
    ],
    header: 'access-matrix-header',
    header2: [
      'row-label min-w-0 overflow-visible text-[15px] font-medium leading-[22px] text-clip whitespace-normal text-[var(--theme-text)]',
      '[overflow-wrap:anywhere] break-words',
    ],
    fieldPermissionsBlock: 'flex w-full min-w-0 flex-col',
  },
  variants: { disabled: { true: { opCheckbox: 'opacity-45' } } },
})()

export { MatrixPermissionsFrame } from './matrix-shell'
export { usePermissionsField } from './use-permissions-field'

function OpCheckbox({
  checked,
  disabled,
  partialChecked,
  name,
  ariaLabel,
  onChange,
}: {
  checked: boolean
  disabled?: boolean
  partialChecked?: boolean
  name: string
  ariaLabel?: string
  onChange: (on: boolean) => void
}) {
  const { disabled: formDisabled } = usePermissionsField()
  const inputDisabled = Boolean(disabled || formDisabled)

  return (
    <span className={componentStyles.opCheckbox({ disabled: inputDisabled })}>
      <CheckboxInput
        checked={checked}
        BeforeInput={
          <span className='sr-only' id={name}>
            {ariaLabel ?? name}
          </span>
        }
        className='access-matrix-checkbox'
        id={`${name}-checkbox`}
        Label={null}
        name={name}
        partialChecked={partialChecked}
        onToggle={(e) => {
          if (inputDisabled) return
          onChange(e.target.checked)
        }}
        readOnly={inputDisabled}
      />
    </span>
  )
}

function MatrixFieldLabel({ label }: { label: string }) {
  return (
    <span
      className={`access-matrix-field-label ${componentStyles.matrixFieldLabel()}`}
      title={label}
    >
      {matrixLeafFieldLabel(label)}
    </span>
  )
}

type MatrixEntityRowProps = {
  ops: string[]
  columns?: string[]
  label: string
  /** Small tag after the label, e.g. "Collection" or "Global", for mixed lists. */
  badge?: string
  slug: string
  allOn: boolean
  allPartial?: boolean
  opChecked: (op: string) => boolean
  opAllowed?: (op: string) => boolean
  onToggleAll: (on: boolean) => void
  onToggleOp: (op: string, on: boolean) => void
  children?: ReactNode
}

export function MatrixEntityRow({
  ops,
  columns,
  label,
  badge,
  slug,
  allOn,
  allPartial = false,
  opChecked,
  opAllowed,
  onToggleAll,
  onToggleOp,
  children,
}: MatrixEntityRowProps) {
  const { t } = useAccessSuiteTranslation()
  const [collapsed, setCollapsed] = useState(true)
  const panelId = useId()
  const opAria = (op: string, context: string) =>
    t('accessSuite:rbac:matrixOpAria', { context, op })
  const canOp = (op: string) => opAllowed?.(op) !== false
  const colOps = columns ?? ops
  const rowOpSet = new Set(ops)

  const toggleCollapsed = () => setCollapsed((c) => !c)

  return (
    <section className='access-matrix-card'>
      <MatrixRow
        className={componentStyles.header()}
        onToggleExpand={toggleCollapsed}
        opsCount={colOps.length}
      >
        <span className={matrixLeadCell}>
          <OpCheckbox
            ariaLabel={opAria('all', label)}
            checked={allOn}
            partialChecked={allPartial}
            disabled={ops.every((op) => !canOp(op))}
            name={`${slug}-all`}
            onChange={onToggleAll}
          />
        </span>
        <span className={`access-matrix-entity-label ${matrixLabelCell} access-matrix-tree-cell`}>
          {/* Chevron leads the name: same 24px control and spacing as the nested tree rows. */}
          <button
            aria-controls={panelId}
            aria-expanded={!collapsed}
            aria-label={
              collapsed
                ? t('accessSuite:rbac:matrixExpandSection', { label })
                : t('accessSuite:rbac:matrixCollapseSection', { label })
            }
            className='access-matrix-tree-toggle access-matrix-expand'
            type='button'
          >
            <ChevronIcon direction={collapsed ? undefined : 'up'} />
          </button>
          {/* Not Payload's RowLabel: it reads the surrounding Form, which the key page does not have. */}
          <span className={componentStyles.header2()}>{label}</span>
          {badge ? <span className={componentStyles.entityBadge()}>{badge}</span> : null}
        </span>
        {colOps.map((op) => {
          if (!rowOpSet.has(op)) {
            return <span aria-hidden className={matrixOpColClasses()} key={op} />
          }
          return (
            <span className={matrixOpColClasses()} key={op}>
              <OpCheckbox
                ariaLabel={opAria(op, label)}
                checked={opChecked(op)}
                disabled={!canOp(op)}
                name={`${slug}-${op}`}
                onChange={(on) => onToggleOp(op, on)}
              />
            </span>
          )
        })}
      </MatrixRow>
      <div
        aria-labelledby={`${panelId}-heading`}
        className='access-matrix-content'
        hidden={collapsed}
        id={panelId}
        role='region'
      >
        <span className='sr-only' id={`${panelId}-heading`}>
          {label}
        </span>
        {children}
      </div>
    </section>
  )
}

type FieldPermissionsBlockProps = {
  columns: string[]
  ops: string[]
  fields: FieldPathEntry[]
  tree?: MatrixFieldTreeNode[]
  prefix: string
  fieldOpAllowed?: (path: string, op: string) => boolean
  /** Map entity column id → field op (e.g. globals: publish column → field update). */
  fieldOpForColumn?: (column: string, fieldRowOps: readonly string[]) => string | null
  opChecked: (path: string, op: string) => boolean
  onToggleFieldOp: (path: string, op: string, on: boolean) => void
  onToggleFieldAll: (path: string, on: boolean) => void
}

type FieldTreeContext = Omit<FieldPermissionsBlockProps, 'fields' | 'tree'> & {
  fields: FieldPathEntry[]
  t: ReturnType<typeof useAccessSuiteTranslation>['t']
}

function MatrixFieldTreeRow({
  node,
  depth,
  context,
}: {
  node: MatrixFieldTreeNode
  depth: number
  context: FieldTreeContext
}) {
  const {
    columns,
    fields,
    fieldOpAllowed,
    fieldOpForColumn,
    onToggleFieldAll,
    onToggleFieldOp,
    opChecked,
    ops,
    prefix,
    t,
  } = context
  // Immediate structure opens with its resource; deeper nested groups stay collapsed until expanded.
  const [expanded, setExpanded] = useState(depth === 0)
  const childrenId = useId()
  const hasChildren = node.children.length > 0
  const entry = node.entry
  const rowOps = entry?.ops?.length ? entry.ops : entry ? ops : []
  const fieldOpSet = new Set(rowOps)
  const fieldOpEnabled = (path: string, op: string) => {
    // Ancestor state does not gate a checkbox; the handlers lift ancestor denials when a child is granted.
    return fieldOpAllowed?.(path, op) !== false
  }
  const fieldAllows = (op: string) => {
    if (!entry) return false
    if (entry.allowUpdate === false && op === 'update') return false
    return fieldOpAllowed?.(entry.path, op) !== false
  }
  const subtreeFields = entry
    ? fields.filter((field) => field.path === entry.path || field.path.startsWith(`${entry.path}.`))
    : []
  const selectablePermissions = subtreeFields.flatMap((field) =>
    (field.ops?.length ? field.ops : ops)
      .filter(
        (op) =>
          fieldOpAllowed?.(field.path, op) !== false &&
          !(op === 'update' && field.allowUpdate === false)
      )
      .map((op) => ({ path: field.path, op }))
  )
  const { checked: allOn, partial: partialOn } = matrixSelectionState(
    selectablePermissions.map(({ path, op }) => opChecked(path, op))
  )
  const label = entry ? matrixLeafFieldLabel(entry.label) : node.label
  const rowClass = [
    'access-matrix-tree-row',
    hasChildren ? 'access-matrix-tree-parent' : '',
    depth >= 6 ? 'access-matrix-deep' : '',
    entry ? '' : 'access-matrix-tree-structural',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className='access-matrix-tree-node'>
      <MatrixRow
        className={rowClass}
        onToggleExpand={hasChildren ? () => setExpanded((value) => !value) : undefined}
        opsCount={columns.length}
      >
        <span className={matrixLeadCell}>
          {entry ? (
            <OpCheckbox
              ariaLabel={t('accessSuite:rbac:matrixOpAria', { context: label, op: 'all' })}
              checked={allOn}
              partialChecked={partialOn}
              disabled={selectablePermissions.length === 0}
              name={`${prefix}.${entry.path}-all`}
              onChange={(on) => onToggleFieldAll(entry.path, on)}
            />
          ) : null}
        </span>
        <span className={matrixLabelCell}>
          {/* Indentation moves the whole label cell, chevron slot included; no connector drawing. */}
          <span
            className='access-matrix-tree-cell'
            style={{ paddingInlineStart: `${(depth + 1) * MATRIX_TREE_INDENT_PX}px` }}
          >
            {hasChildren ? (
              <button
                aria-controls={childrenId}
                aria-expanded={expanded}
                aria-label={
                  expanded
                    ? t('accessSuite:rbac:matrixCollapseSection', { label })
                    : t('accessSuite:rbac:matrixExpandSection', { label })
                }
                className='access-matrix-tree-toggle'
                type='button'
              >
                <ChevronIcon direction={expanded ? 'up' : undefined} />
              </button>
            ) : (
              <span aria-hidden className='access-matrix-tree-toggle-spacer' />
            )}
            <MatrixFieldLabel label={label} />
          </span>
        </span>
        {columns.map((column) => {
          const fieldOp =
            entry &&
            (fieldOpForColumn?.(column, rowOps) ?? (fieldOpSet.has(column) ? column : null))
          if (!entry || !fieldOp) {
            return <span aria-hidden className={matrixOpColClasses()} key={column} />
          }
          const enabled = fieldOpEnabled(entry.path, fieldOp) && fieldAllows(fieldOp)
          return (
            <span className={matrixOpColClasses()} key={column}>
              <OpCheckbox
                ariaLabel={t('accessSuite:rbac:matrixOpAria', { context: label, op: fieldOp })}
                checked={enabled && opChecked(entry.path, fieldOp)}
                disabled={!enabled}
                name={`${prefix}.${entry.path}-${fieldOp}`}
                onChange={(on) => onToggleFieldOp(entry.path, fieldOp, on)}
              />
            </span>
          )
        })}
      </MatrixRow>
      {hasChildren ? (
        <div className='access-matrix-tree-children' hidden={!expanded} id={childrenId}>
          {node.children.map((child) => (
            <MatrixFieldTreeRow context={context} depth={depth + 1} key={child.id} node={child} />
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function FieldPermissionsBlock({
  columns,
  ops,
  fields,
  tree,
  prefix,
  fieldOpAllowed,
  fieldOpForColumn,
  opChecked,
  onToggleFieldOp,
  onToggleFieldAll,
}: FieldPermissionsBlockProps) {
  const { t } = useAccessSuiteTranslation()
  if (fields.length === 0) {
    return <p className={matrixEmpty}>{t('accessSuite:rbac:matrixNoFieldPermissions')}</p>
  }

  const rows =
    tree ?? fields.map((entry) => ({ id: entry.path, label: entry.label, entry, children: [] }))
  const context = {
    columns,
    fields,
    ops,
    prefix,
    fieldOpAllowed,
    fieldOpForColumn,
    opChecked,
    onToggleFieldOp,
    onToggleFieldAll,
    t,
  }

  return (
    <div className={componentStyles.fieldPermissionsBlock()}>
      <div className='access-matrix-field-tree'>
        {rows.map((node) => (
          <MatrixFieldTreeRow context={context} depth={0} key={node.id} node={node} />
        ))}
      </div>
    </div>
  )
}
