import { tv } from 'tailwind-variants'

const matrixGridStyles = tv({
  base: [
    'grid w-full min-w-full items-center gap-x-[calc(var(--base)*0.45)] [grid-template-columns:var(--access-matrix-cols)]',
  ],
})

/** Tailwind tokens for permissions matrix — scanned by host admin Tailwind (@source payload-access-suite). */

export const MATRIX_COLS_VAR = '--access-matrix-cols'

const CHECK_COL = '2.25rem'
/** Minimum label track keeps names readable while leaving operation columns right-aligned. */
const LABEL_MIN_COL_REM = 12
/** Operation column width. */
const OP_COL_PX = 72
/** Indentation per nesting level; moves the label cell, chevron slot included. */
export const MATRIX_TREE_INDENT_PX = 24
/** Trailing track reserved for the expand/collapse chevron. */
const CHEVRON_COL_REM = 4.25

export function entityGrid(opsCount: number): string {
  return `${CHECK_COL} minmax(${LABEL_MIN_COL_REM}rem, 1fr) repeat(${opsCount}, ${OP_COL_PX}px) ${CHEVRON_COL_REM}rem`
}

export function matrixMinWidthPx(opsCount: number): number {
  const px = 16
  const rem = (n: number) => n * px
  return rem(2.25) + rem(LABEL_MIN_COL_REM) + opsCount * OP_COL_PX + rem(CHEVRON_COL_REM) + rem(2)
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
      body: 'min-h-[calc(var(--base)*2.25)]',
      head: 'min-h-0 py-0',
    },
  },
})

/** Permission column cell — shared by header row and entity/field rows. */
export function matrixOpColClasses(variant: 'head' | 'body' = 'body'): string {
  return matrixOpColumn({ variant })
}
