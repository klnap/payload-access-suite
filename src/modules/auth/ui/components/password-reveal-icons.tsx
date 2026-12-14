import type { ReactNode } from 'react'

type IconProps = { className?: string }

function Svg({ className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      aria-hidden
      className={className}
      fill='none'
      height='1em'
      stroke='currentColor'
      strokeLinecap='round'
      strokeLinejoin='round'
      strokeWidth={2}
      viewBox='0 0 24 24'
      width='1em'
      xmlns='http://www.w3.org/2000/svg'
    >
      {children}
    </svg>
  )
}

/** Standard eye icon, shown while the password is hidden (action: reveal). */
export function IconPasswordHidden({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d='M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0' />
      <circle cx='12' cy='12' r='3' />
    </Svg>
  )
}

/** Standard eye-off icon, shown while the password is visible (action: hide). */
export function IconPasswordVisible({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d='M10.73 5.08A10.43 10.43 0 0 1 12 5c4.5 0 8.34 2.74 9.94 6.65a1 1 0 0 1 0 .7 10.8 10.8 0 0 1-1.67 2.68' />
      <path d='M6.61 6.61A10.75 10.75 0 0 0 2.06 11.65a1 1 0 0 0 0 .7C3.66 16.26 7.5 19 12 19a10.75 10.75 0 0 0 5.39-1.61' />
      <path d='M14.12 14.12a3 3 0 1 1-4.24-4.24' />
      <path d='m2 2 20 20' />
    </Svg>
  )
}
