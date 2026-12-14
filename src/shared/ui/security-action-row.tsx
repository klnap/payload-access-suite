'use client'

import type { ReactNode } from 'react'

/**
 * Settings-style row for the Security tab: heading and description on the left, a native
 * button on the right.
 */
export function SecurityActionRow({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action: ReactNode
}) {
  return (
    <div className='mx-[calc(var(--gutter-h)*-1)] flex flex-wrap items-center justify-between gap-4 px-[var(--gutter-h)] py-6'>
      <div className='min-w-0'>
        <h3 className='m-0 text-base font-medium text-[var(--theme-text)]'>{title}</h3>
        <p className='m-0 mt-1.5 text-sm leading-5 text-[var(--theme-elevation-600)]'>
          {description}
        </p>
      </div>
      <div className='shrink-0'>{action}</div>
    </div>
  )
}
