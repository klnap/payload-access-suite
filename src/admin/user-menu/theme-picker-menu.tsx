'use client'

import { Menu } from '@base-ui/react/menu'
import { ChevronIcon } from '@payloadcms/ui'
import { tv } from 'tailwind-variants'
import { useAccessSuiteTranslation } from '../../shared/i18n/use-access-suite-translation'

export type ThemeChoice = 'auto' | 'light' | 'dark'

const THEME_OPTIONS: {
  value: ThemeChoice
  labelKey: 'accessSuite:rbac:themeSystem' | 'general:light' | 'general:dark'
}[] = [
  { value: 'auto', labelKey: 'accessSuite:rbac:themeSystem' },
  { value: 'light', labelKey: 'general:light' },
  { value: 'dark', labelKey: 'general:dark' },
]

// NOTE: class names must be literal strings in tv() — no variable interpolation.
const themePickerMenu = {
  flyoutPositioner: tv({
    base: 'z-[calc(var(--z-popup,60)+2)] outline-none',
  }),

  flyoutPopup: tv({
    base: [
      'flex min-w-[160px] flex-col gap-1 rounded-[var(--style-radius-m)] p-1',
      'border border-[var(--theme-elevation-100)]',
      'bg-[var(--theme-elevation-50)] text-[var(--theme-text)] shadow-[0_8px_24px_rgba(0,0,0,0.12),0_1px_2px_rgba(0,0,0,0.06)]',
    ],
  }),

  flyoutDot: tv({
    base: 'mx-1 block size-1 shrink-0 rounded-full',
    variants: {
      active: {
        true: 'bg-[var(--theme-text)]',
        false: 'bg-transparent',
      },
    },
  }),

  flyoutItemLabel: tv({
    base: 'min-w-0 flex-1 truncate text-[14px] font-medium leading-[22px]',
    variants: {
      active: {
        true: 'text-[var(--theme-elevation-450)]',
        false: 'text-[var(--theme-text)]',
      },
    },
  }),
}

type FooterMenuItemClass = (options?: {
  className?: string
  tone?: 'default' | 'logout'
  submenuOpen?: boolean
  flyoutItem?: boolean
}) => string

type Props = {
  activeTheme: ThemeChoice
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelect: (value: ThemeChoice) => void
  themeOpen: boolean
  triggerWrap: () => string
  menuItem: FooterMenuItemClass
  menuItemRow: () => string
  menuItemLabel: () => string
  themeChevron: () => string
}

function ThemeIcon() {
  return (
    <svg
      aria-hidden
      className='icon icon--theme'
      fill='none'
      height='18'
      viewBox='0 0 15 15'
      width='18'
      xmlns='http://www.w3.org/2000/svg'
    >
      <g clipPath='url(#pcs-theme-clip)'>
        <circle cx='7.5' cy='7.5' r='6.443' stroke='currentColor' strokeWidth='1.333' />
        <path d='M7.5 11.944a4.444 4.444 0 0 0 0-8.888z' fill='currentColor' />
      </g>
      <defs>
        <clipPath id='pcs-theme-clip'>
          <path d='M0 0h15v15H0z' fill='#fff' />
        </clipPath>
      </defs>
    </svg>
  )
}

export function ThemePickerMenu({
  activeTheme,
  open,
  onOpenChange,
  onSelect,
  themeOpen,
  triggerWrap,
  menuItem,
  menuItemRow,
  menuItemLabel,
  themeChevron,
}: Props) {
  const { t } = useAccessSuiteTranslation()

  return (
    <Menu.SubmenuRoot onOpenChange={onOpenChange} open={open}>
      <Menu.SubmenuTrigger
        className={triggerWrap()}
        nativeButton={false}
        openOnHover={false}
        render={(props) => (
          <div
            {...props}
            aria-expanded={themeOpen}
            aria-haspopup='menu'
            className={menuItem({ submenuOpen: themeOpen })}
            onClick={(event) => {
              event.stopPropagation()
              props.onClick?.(event)
            }}
            onMouseDown={(event) => {
              event.stopPropagation()
              props.onMouseDown?.(event)
            }}
          >
            <span className={menuItemRow()}>
              <ThemeIcon />
              <span className={menuItemLabel()}>{t('accessSuite:rbac:themeNav')}</span>
              <ChevronIcon className={themeChevron()} direction='right' />
            </span>
          </div>
        )}
      />
      <Menu.Portal>
        <Menu.Positioner
          align='start'
          className={themePickerMenu.flyoutPositioner()}
          side='inline-end'
          sideOffset={2}
        >
          <Menu.Popup
            className={themePickerMenu.flyoutPopup()}
            onMouseDown={(event) => {
              event.stopPropagation()
            }}
          >
            <Menu.RadioGroup
              onValueChange={(value) => onSelect(value as ThemeChoice)}
              value={activeTheme}
            >
              {THEME_OPTIONS.map((option) => {
                const active = option.value === activeTheme
                const label = t(option.labelKey)
                return (
                  <Menu.RadioItem
                    className={menuItem({
                      flyoutItem: true,
                      className: active ? 'cursor-not-allowed' : undefined,
                    })}
                    key={option.value}
                    onClick={(event) => {
                      event.stopPropagation()
                    }}
                    onMouseDown={(event) => {
                      event.stopPropagation()
                    }}
                    value={option.value}
                  >
                    <span aria-hidden className={themePickerMenu.flyoutDot({ active })} />
                    <span className={themePickerMenu.flyoutItemLabel({ active })}>{label}</span>
                  </Menu.RadioItem>
                )
              })}
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.SubmenuRoot>
  )
}
