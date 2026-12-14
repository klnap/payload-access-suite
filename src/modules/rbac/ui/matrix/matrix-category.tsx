import type { ReactNode } from 'react'

/**
 * Category block in the permissions matrix: optional full-width divider above, heading, then resources.
 * The divider's horizontal extent is set in CSS so it matches the operation header separator.
 */
export function MatrixCategory({
  title,
  showDivider,
  children,
}: {
  title: ReactNode
  showDivider: boolean
  children: ReactNode
}) {
  return (
    <section className='access-matrix-category'>
      {showDivider ? <div aria-hidden className='access-matrix-category-divider' /> : null}
      <h3 className='access-matrix-category-title'>{title}</h3>
      {children}
    </section>
  )
}
