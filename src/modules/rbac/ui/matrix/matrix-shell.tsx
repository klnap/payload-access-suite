'use client'

import type { CSSProperties, ReactNode, UIEvent } from 'react'
import { useCallback, useRef } from 'react'
import { tv } from 'tailwind-variants'

import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { MatrixColumnHeads } from './matrix-heads'
import { matrixMinWidth } from './matrix-tw'

const componentStyles = tv({
  slots: {
    matrixPermissionsFrame: 'access-permissions-matrix w-full min-w-0',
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
  const widthStyle = { minWidth: matrixMinWidth(ops.length) } satisfies CSSProperties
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
        <div
          className='access-matrix-scroll w-full min-w-0 overflow-x-auto'
          aria-label={t('accessSuite:rbac:matrixRolePermissionsAria')}
          role='region'
          tabIndex={0}
          onScroll={syncHeadsToBody}
          ref={bodyScrollRef}
        >
          <div style={widthStyle}>
            <div className={componentStyles.matrixPermissionsFrame4()}>{children}</div>
          </div>
        </div>
      </div>
    </div>
  )
}
