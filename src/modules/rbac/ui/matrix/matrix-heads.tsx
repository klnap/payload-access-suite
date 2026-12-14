'use client'

import { tv } from 'tailwind-variants'

import { MatrixGrid } from './matrix-grid'
import { matrixLabelCell, matrixLeadCell, matrixOpColClasses } from './matrix-tw'

const componentStyles = tv({
  slots: {
    matrixColumnHeads: 'access-matrix-heads-row min-h-[48px] py-0',
    matrixColumnHeads2: [
      'm-0 block w-full text-center text-[12px] font-normal uppercase leading-[18px]',
      'text-[var(--theme-text)] opacity-100',
    ],
  },
})()

export function MatrixColumnHeads({ ops }: { ops: string[] }) {
  return (
    <MatrixGrid className={componentStyles.matrixColumnHeads()} opsCount={ops.length} role='list'>
      <span aria-hidden className={matrixLeadCell} />
      <span aria-hidden className={matrixLabelCell} />
      {ops.map((op) => (
        <span className={matrixOpColClasses('head')} key={op} role='listitem'>
          <span className={componentStyles.matrixColumnHeads2()}>{op}</span>
        </span>
      ))}
    </MatrixGrid>
  )
}
