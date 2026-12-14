import { tv } from 'tailwind-variants'
import { personInitials } from '../../core/identity/person-name'

type Props = {
  firstName?: string
  lastName?: string
  /** Shown when there is no name (for example an email address). */
  fallback?: string
  size?: 'sm' | 'md' | 'lg' | 'footer'
  src?: string
}

// NOTE: class names must be literal strings in tv() — no variable interpolation.
const userAvatarMark = tv({
  slots: {
    root: [
      'grid shrink-0 place-items-center rounded-full',
      'bg-[var(--theme-elevation-150)] text-[var(--theme-elevation-800)]',
    ],
    letter: 'block font-normal leading-none',
  },
  variants: {
    size: {
      sm: {
        root: [
          'size-7',
          'shadow-[0_0_0_0.0625rem_var(--theme-bg),0_0_0_0.125rem_var(--theme-elevation-150)]',
        ],
        letter: 'translate-y-[0.06em] text-[0.95rem]',
      },
      md: {
        root: [
          'size-[2.5rem]',
          'shadow-[0_0_0_0.125rem_var(--theme-bg),0_0_0_0.1875rem_var(--theme-elevation-150)]',
        ],
        letter: 'translate-y-[0.06em] text-[1.4rem]',
      },
      lg: {
        root: [
          'size-20',
          'shadow-[0_0_0_0.2rem_var(--theme-bg),0_0_0_0.3rem_var(--theme-elevation-150)]',
        ],
        letter: 'translate-y-[0.04em] text-[2.1rem]',
      },
      footer: {
        root: 'access-user-avatar-mark--footer',
        letter: 'access-user-avatar-letter--footer',
      },
    },
  },
  defaultVariants: {
    size: 'md',
  },
})

/** Letter avatar — same mark as sidebar footer. */
export function UserAvatarMark({ firstName, lastName, fallback, size = 'md', src }: Props) {
  const letter = personInitials({ firstName, lastName }, fallback)
  const styles = userAvatarMark({ size })

  return (
    <span aria-hidden className={styles.root()}>
      <span className={styles.letter()}>{letter}</span>
      {src ? (
        <img
          alt=''
          className='access-user-footer-avatar-image'
          decoding='async'
          key={src}
          onError={(event) => {
            event.currentTarget.hidden = true
          }}
          src={src}
        />
      ) : null}
    </span>
  )
}
