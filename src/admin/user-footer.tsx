'use client'

import { Menu } from '@base-ui/react/menu'
import {
  ConfirmationModal,
  toast,
  useAuth,
  useConfig,
  useModal,
  useRouteTransition,
  useTheme,
  useTranslation,
} from '@payloadcms/ui'
import { useRouter } from 'next/navigation'
import { formatAdminURL } from 'payload/shared'
import { Fragment, useEffect, useState } from 'react'
import { personDisplayName } from '../core/identity/person-name'
import { runSignOut } from '../modules/auth/ui/run-sign-out'
import { canUseAdminShell } from '../modules/rbac/access/admin-panel-user'
import { useAccessSuiteTranslation } from '../shared/i18n/use-access-suite-translation'
import { ACCOUNT_BASE_PATH } from '../shared/paths/account-paths'
import { UserAvatarMark } from '../shared/ui/user-avatar-mark'
import { AccountIcon, FooterIcon, LogoutIcon } from './user-footer/icons'
import { FooterMenuItem } from './user-footer/menu-item'
import { DEFAULT_SLOTS, type UserFooterSlot } from './user-footer/slots'
import { userFooter } from './user-footer/styles'
import { type ThemeChoice, ThemePickerMenu } from './user-menu/theme-picker-menu'

// Stable public names: client.ts imports these from this path, so keep the re-exports.
export { FooterIcon } from './user-footer/icons'

export { FooterMenuItem, type FooterMenuItemProps } from './user-footer/menu-item'
export type { UserFooterSlot } from './user-footer/slots'

const LOGOUT_MODAL_SLUG = 'access-user-footer-logout'

function getAvatarSrc(user: unknown): string | undefined {
  if (!user || typeof user !== 'object') return undefined
  const avatar = (user as { avatar?: unknown }).avatar
  const candidates =
    typeof avatar === 'string'
      ? [avatar]
      : avatar && typeof avatar === 'object'
        ? [
            (avatar as { url?: unknown }).url,
            (avatar as { sizes?: { thumbnail?: { url?: unknown } } }).sizes?.thumbnail?.url,
          ]
        : []

  return candidates.find(
    (candidate): candidate is string =>
      typeof candidate === 'string' && /^(https?:\/\/|\/(?!\/))/.test(candidate)
  )
}

export type UserFooterProps = {
  /** Main-section order. Defaults to Account, then Theme. */
  readonly slots?: readonly UserFooterSlot[]
}

export function UserFooter({ slots = DEFAULT_SLOTS }: UserFooterProps = {}) {
  const { permissions, setUser, user } = useAuth()
  const { config } = useConfig()
  const { startRouteTransition } = useRouteTransition()
  const router = useRouter()
  const { autoMode, setTheme, theme } = useTheme()
  const { t: tAccessSuite } = useAccessSuiteTranslation()
  const { t } = useTranslation()
  const { oneModalIsOpen, openModal } = useModal()
  const [open, setOpen] = useState(false)
  const [themeOpen, setThemeOpen] = useState(false)
  const [logoutBusy, setLogoutBusy] = useState(false)

  useEffect(() => {
    if (!open) setThemeOpen(false)
  }, [open])

  useEffect(() => {
    if (open && oneModalIsOpen) setOpen(false)
  }, [open, oneModalIsOpen])

  if (!canUseAdminShell(user, permissions)) return null

  const identity = user as { firstName?: string; lastName?: string }
  const displayName = personDisplayName(identity)
  const displayEmail = String((user as { email?: string }).email ?? '')
  const avatarSrc = getAvatarSrc(user)

  const activeTheme: ThemeChoice = autoMode ? 'auto' : theme

  const loginHref = formatAdminURL({
    adminRoute: config.routes.admin,
    path: config.admin.routes.login ?? '/login',
  })

  const requestLogout = () => {
    setOpen(false)
    openModal(LOGOUT_MODAL_SLUG)
  }

  const confirmLogout = () => {
    if (logoutBusy) return
    setLogoutBusy(true)
    void (async () => {
      try {
        await runSignOut()
        setUser(null)
        toast.success(t('authentication:loggedOutSuccessfully'))
        startRouteTransition(() => router.push(loginHref))
      } catch {
        toast.error(t('error:unspecific'))
      } finally {
        setLogoutBusy(false)
      }
    })()
  }

  const accountHref = formatAdminURL({
    adminRoute: config.routes.admin,
    path: ACCOUNT_BASE_PATH,
  })

  const selectTheme = (value: ThemeChoice) => {
    ;(setTheme as (next: ThemeChoice) => void)(value)
  }

  return (
    <div className={userFooter.shell()}>
      <Menu.Root modal={false} onOpenChange={setOpen} open={open}>
        <Menu.Trigger
          nativeButton={false}
          render={(props) => (
            <div
              {...props}
              aria-expanded={open}
              aria-haspopup='menu'
              className={userFooter.trigger({ open })}
            >
              <UserAvatarMark
                fallback={displayEmail}
                firstName={identity.firstName}
                lastName={identity.lastName}
                size='footer'
                src={avatarSrc}
              />
              <span className='access-user-footer-identity flex min-w-0 flex-1 flex-col overflow-hidden'>
                <span className={userFooter.triggerName()}>{displayName || '—'}</span>
                <span className={userFooter.triggerEmail()}>{displayEmail || '—'}</span>
              </span>
            </div>
          )}
        />
        <Menu.Portal>
          <Menu.Positioner
            align='start'
            className={userFooter.positioner()}
            side='top'
            sideOffset={2}
          >
            <Menu.Popup className={userFooter.popup({ class: 'access-user-footer-popup' })}>
              <div className={userFooter.popupBody()}>
                {slots.map((slot) => {
                  if (slot.kind === 'account') {
                    return (
                      <FooterMenuItem
                        icon={<AccountIcon />}
                        key='account'
                        label={tAccessSuite('accessSuite:rbac:accountNav')}
                        onSelect={() => {
                          startRouteTransition(() => router.push(accountHref))
                        }}
                      />
                    )
                  }
                  if (slot.kind === 'theme') {
                    return (
                      <ThemePickerMenu
                        activeTheme={activeTheme}
                        key='theme'
                        menuItem={userFooter.menuItem}
                        menuItemLabel={userFooter.menuItemLabel}
                        menuItemRow={userFooter.menuItemRow}
                        onOpenChange={setThemeOpen}
                        onSelect={selectTheme}
                        open={themeOpen && open}
                        themeChevron={userFooter.themeChevron}
                        themeOpen={themeOpen}
                        triggerWrap={userFooter.triggerWrap}
                      />
                    )
                  }
                  if (slot.kind === 'link') {
                    return (
                      <FooterMenuItem
                        external={slot.external}
                        href={slot.href}
                        icon={slot.icon ? <FooterIcon name={slot.icon} /> : undefined}
                        key={slot.id}
                        label={slot.label}
                        onSelect={
                          slot.external
                            ? undefined
                            : () => {
                                startRouteTransition(() => router.push(slot.href))
                              }
                        }
                      />
                    )
                  }
                  return <Fragment key={slot.id}>{slot.component}</Fragment>
                })}
              </div>
              <div aria-hidden className={userFooter.logoutDivider()} />
              <div className={userFooter.logoutSection()}>
                <Menu.Item
                  className={userFooter.menuItem({ tone: 'logout' })}
                  onClick={requestLogout}
                >
                  <LogoutIcon />
                  <span className={userFooter.menuItemLabel({ tone: 'logout' })}>
                    {tAccessSuite('accessSuite:rbac:footerLogoutNav')}
                  </span>
                </Menu.Item>
              </div>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <ConfirmationModal
        body={tAccessSuite('accessSuite:rbac:footerLogoutConfirmBody')}
        cancelLabel={t('general:cancel')}
        confirmLabel={tAccessSuite('accessSuite:rbac:footerLogoutNav')}
        confirmingLabel={t('authentication:loggingOut')}
        heading={tAccessSuite('accessSuite:rbac:footerLogoutConfirmHeading')}
        modalSlug={LOGOUT_MODAL_SLUG}
        onConfirm={confirmLogout}
      />
    </div>
  )
}
