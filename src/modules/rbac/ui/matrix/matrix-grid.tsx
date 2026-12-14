'use client'

import type { CSSProperties, HTMLAttributes, MouseEventHandler, ReactNode } from 'react'
import { tv } from 'tailwind-variants'

import { entityGrid, MATRIX_COLS_VAR, matrixGrid } from './matrix-tw'

const matrixGridStyles = tv({ base: matrixGrid })

function matrixColsStyle(opsCount: number): CSSProperties {
  return {
    [MATRIX_COLS_VAR]: entityGrid(opsCount),
    width: '100%',
    maxWidth: '100%',
  } as CSSProperties
}

type MatrixGridProps = {
  opsCount: number
  className?: string
  style?: CSSProperties
  children: ReactNode
} & Omit<HTMLAttributes<HTMLDivElement>, 'className' | 'children' | 'style'>

export function MatrixGrid({ opsCount, className, children, style, ...rest }: MatrixGridProps) {
  return (
    <div
      className={matrixGridStyles({ class: className })}
      style={{ ...matrixColsStyle(opsCount), ...style }}
      {...rest}
    >
      {children}
    </div>
  )
}

const matrixRowSurface = tv({ base: 'access-matrix-row' })

const interactiveRowTargets =
  'button, input, label, select, textarea, a, [role="checkbox"], [contenteditable="true"]'

export function shouldToggleMatrixRow(target: Pick<Element, 'closest'> | null): boolean {
  if (!target) return true
  const isChevron = Boolean(target.closest('.access-matrix-tree-toggle'))
  return isChevron || !target.closest(interactiveRowTargets)
}

type MatrixRowProps = {
  opsCount: number
  className?: string
  onToggleExpand?: () => void
  children: ReactNode
}

/**
 * One matrix row. The outer surface is full width and carries the hover background and the
 * separator; the grid inside carries the horizontal inset, so the surface never has padding.
 */
export function MatrixRow({ opsCount, className, onToggleExpand, children }: MatrixRowProps) {
  const handleClick: MouseEventHandler<HTMLDivElement> | undefined = onToggleExpand
    ? (event) => {
        const target = event.target
        const element =
          typeof target === 'object' &&
          target !== null &&
          'closest' in target &&
          typeof target.closest === 'function'
            ? (target as Pick<Element, 'closest'>)
            : null

        // Keep nested expandable rows independent and never turn their controls into toggles.
        event.stopPropagation()
        if (shouldToggleMatrixRow(element)) onToggleExpand()
      }
    : undefined

  return (
    <div
      className={matrixRowSurface({
        class: [className, onToggleExpand ? 'access-matrix-row--expandable' : ''],
      })}
      onClick={handleClick}
    >
      <MatrixGrid className='access-matrix-row-grid' opsCount={opsCount}>
        {children}
      </MatrixGrid>
    </div>
  )
}
