'use client'

import type { CSSProperties, ReactNode, UIEvent } from 'react'
import { useCallback, useRef } from 'react'
import { tv } from 'tailwind-variants'

import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { MatrixColumnHeads } from './matrix-heads'
import { matrixMinWidthPx } from './matrix-tw'

const componentStyles = tv({
  slots: {
    matrixPermissionsFrame: 'access-permissions-matrix w-full max-w-none',
    matrixPermissionsFrame2: [
      'access-matrix-heads-band sticky top-[var(--doc-controls-height,0px)] z-[3]',
      'mb-8 -mx-[var(--gutter-h)] border-b border-[var(--theme-elevation-100)]',
      'px-[var(--gutter-h)]',
    ],
    matrixPermissionsFrame3: [
      'access-matrix-heads-scroll w-full min-w-0 overflow-x-auto overflow-y-visible',
      '[scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden',
    ],
    matrixPermissionsFrame4: 'flex w-full min-w-full flex-col',
  },
})()

type Props = {
  ops: string[]
  children: ReactNode
}

export function MatrixPermissionsFrame({ ops, children }: Props) {
  const { t } = useAccessSuiteTranslation()
  const minWidth = matrixMinWidthPx(ops.length)
  const widthStyle = { minWidth: `${minWidth}px` } satisfies CSSProperties
  const headsScrollRef = useRef<HTMLDivElement>(null)
  const bodyScrollRef = useRef<HTMLDivElement>(null)

  const syncHeadsToBody = useCallback((e: UIEvent<HTMLDivElement>) => {
    const x = e.currentTarget.scrollLeft
    if (headsScrollRef.current && headsScrollRef.current.scrollLeft !== x) {
      headsScrollRef.current.scrollLeft = x
    }
  }, [])

  const syncBodyToHeads = useCallback((e: UIEvent<HTMLDivElement>) => {
    const x = e.currentTarget.scrollLeft
    if (bodyScrollRef.current && bodyScrollRef.current.scrollLeft !== x) {
      bodyScrollRef.current.scrollLeft = x
    }
  }, [])

  return (
    <div className={componentStyles.matrixPermissionsFrame()}>
      <div className='relative w-full min-w-0'>
        <div className={componentStyles.matrixPermissionsFrame2()}>
          <div
            className={componentStyles.matrixPermissionsFrame3()}
            onScroll={syncBodyToHeads}
            ref={headsScrollRef}
          >
            <div className='access-matrix-heads-inner' style={widthStyle}>
              <MatrixColumnHeads ops={ops} />
            </div>
          </div>
        </div>
        {/* Extends the gutter on both sides so category dividers match the operation header separator. */}
        <div
          className='-mx-[var(--gutter-h)] w-[calc(100%+var(--gutter-h)*2)] min-w-0 overflow-x-auto overflow-y-visible px-[var(--gutter-h)]'
          onScroll={syncHeadsToBody}
          ref={bodyScrollRef}
        >
          <div style={widthStyle}>
            <div
              aria-label={t('accessSuite:rbac:matrixRolePermissionsAria')}
              className={componentStyles.matrixPermissionsFrame4()}
              role='region'
            >
              {children}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
