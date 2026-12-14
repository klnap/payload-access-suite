import { tv } from 'tailwind-variants'

// NOTE: class names must be literal strings in tv() — no variable interpolation.
export const userFooter = {
  shell: tv({
    base: [
      'access-user-footer-shell relative box-border flex w-full min-w-0 shrink-0 self-stretch',
      'bg-[var(--theme-bg)]',
    ],
  }),

  triggerWrap: tv({
    base: 'block min-w-0 outline-none',
  }),

  trigger: tv({
    base: [
      'access-user-footer-trigger flex w-full min-w-0 cursor-pointer items-center gap-3',
      'rounded-[var(--style-radius-m)] px-2.5 py-2',
      'hover:bg-[var(--theme-elevation-50)]',
    ],
    variants: {
      open: {
        true: 'bg-[var(--theme-elevation-50)]',
      },
    },
  }),

  triggerName: tv({
    base: 'access-user-footer-name truncate text-[14px] font-medium text-[var(--theme-text)]',
  }),

  triggerEmail: tv({
    base: 'access-user-footer-email truncate text-[13px] text-[var(--theme-elevation-500)]',
  }),

  positioner: tv({
    base: 'z-[var(--z-nav)] box-border w-[var(--anchor-width)] min-w-[var(--anchor-width)] outline-none',
  }),

  popup: tv({
    base: [
      'box-border flex w-full min-w-full max-w-full flex-col gap-0',
      'rounded-[var(--style-radius-m)] p-2',
      'border border-[var(--theme-elevation-100)]',
      'bg-[var(--theme-elevation-50)] text-[var(--theme-text)] shadow-[0_8px_24px_rgba(0,0,0,0.12),0_1px_2px_rgba(0,0,0,0.06)]',
    ],
  }),

  menuItem: tv({
    base: [
      'flex w-full cursor-pointer items-center gap-2.5',
      'rounded-[var(--style-radius-s)] border-0 bg-transparent',
      'min-h-[38px] px-3 py-2 text-left text-[14px] font-medium leading-[22px] text-inherit',
      'no-underline decoration-transparent outline-none',
      'hover:no-underline focus:no-underline',
      'hover:bg-[var(--theme-elevation-100)]',
      'data-highlighted:bg-[var(--theme-elevation-100)]',
      '[&_.icon]:size-[18px] [&_.icon]:shrink-0 [&_.icon]:text-[var(--theme-elevation-500)]',
    ],
    variants: {
      tone: {
        default: {},
        logout: [
          'text-[#e53935]',
          'hover:bg-[color-mix(in_srgb,#e53935_16%,transparent)]',
          'focus-visible:bg-[color-mix(in_srgb,#e53935_16%,transparent)]',
          'data-highlighted:bg-[color-mix(in_srgb,#e53935_16%,transparent)]',
          '[html[data-theme=dark]_&]:text-[#ff6b6b]',
          '[html[data-theme=dark]_&]:hover:bg-[color-mix(in_srgb,#ff6b6b_18%,transparent)]',
          '[html[data-theme=dark]_&]:focus-visible:bg-[color-mix(in_srgb,#ff6b6b_18%,transparent)]',
          '[html[data-theme=dark]_&]:data-highlighted:bg-[color-mix(in_srgb,#ff6b6b_18%,transparent)]',
          '[&_.icon]:text-[#e53935]',
          '[html[data-theme=dark]_&]:[&_.icon]:text-[#ff6b6b]',
        ],
      },
      submenuOpen: {
        true: ['bg-[var(--theme-elevation-100)]'],
      },
      flyoutItem: {
        true: 'data-disabled:cursor-not-allowed data-disabled:text-[var(--theme-elevation-350)]',
      },
    },
    defaultVariants: {
      tone: 'default',
    },
  }),

  menuItemLabel: tv({
    base: 'min-w-0 flex-1 truncate text-[14px] font-medium leading-[22px]',
    variants: {
      tone: {
        default: {},
        logout: 'text-[#e53935] [html[data-theme=dark]_&]:text-[#ff6b6b]',
      },
    },
    defaultVariants: {
      tone: 'default',
    },
  }),

  menuItemRow: tv({
    base: 'flex w-full min-w-0 items-center gap-2',
  }),

  popupBody: tv({
    base: 'box-border',
  }),

  logoutDivider: tv({
    base: 'my-1.5 w-full border-t border-[var(--theme-elevation-100)]',
  }),

  logoutSection: tv({
    base: 'box-border',
  }),

  themeChevron: tv({
    base: 'ms-auto size-[18px] shrink-0 text-[var(--theme-elevation-500)] rtl:!rotate-90 [&_.stroke]:stroke-current',
  }),
}
