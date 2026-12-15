import { tv } from 'tailwind-variants'

const matrixGridStyles = tv({
  base: [
    'grid w-full min-w-full items-center gap-x-[10px] [grid-template-columns:var(--access-matrix-cols)]',
  ],
})

/** Tailwind tokens for permissions matrix — scanned by host admin Tailwind (@source payload-access-suite). */

export const MATRIX_COLS_VAR = '--access-matrix-cols'

const OP_COL_PX = 80
export const MATRIX_TREE_INDENT_PX = 24

export function entityGrid(opsCount: number): string {
  return `36px minmax(0, 1fr) repeat(${opsCount}, ${OP_COL_PX}px)`
}

// Inset on both sides, bulk selector, resource track, and a 10px gap between tracks.
export function matrixMinWidth(opsCount: number): string {
  const fixed = 32 + 36 + 10 + opsCount * (OP_COL_PX + 10)
  return `calc(${fixed}px + var(--access-resource-width, 288px))`
}

/** Shared empty-state copy under matrix tabs / field blocks. */
export const matrixEmpty =
  'm-0 py-[calc(var(--base)*0.35)] text-sm font-normal leading-relaxed text-[var(--theme-elevation-500)]'

/** Base grid — `MatrixGrid` merges row-specific `className` on top. */
export const matrixGrid = matrixGridStyles()

/** Fixed bulk-selection track: fills its grid track so a missing checkbox never shifts the labels. */
export const matrixLeadCell = 'access-matrix-lead-cell flex size-full items-center justify-center'

export const matrixLabelCell = 'flex min-w-0 items-center justify-start justify-self-stretch'

const matrixOpColumn = tv({
  base: 'flex w-full items-center justify-center justify-self-center',
  variants: {
    variant: {
      body: 'min-h-[32px]',
      head: 'min-h-0 py-0',
    },
  },
})

/** Permission column cell — shared by header row and entity/field rows. */
export function matrixOpColClasses(variant: 'head' | 'body' = 'body'): string {
  return matrixOpColumn({ variant })
}
