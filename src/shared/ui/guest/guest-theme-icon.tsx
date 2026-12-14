type Props = {
  className?: string
  /** Icon of the theme the control switches to. */
  theme: 'light' | 'dark'
}

/** Standard sun / moon outline icons (24px grid, 2px stroke). */
export function GuestThemeIcon({ className, theme }: Props) {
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
      {theme === 'light' ? (
        <>
          <circle cx='12' cy='12' r='4' />
          <path d='M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41' />
        </>
      ) : (
        <path d='M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z' />
      )}
    </svg>
  )
}
