'use client'

import { useConfig } from '@payloadcms/ui'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { formatAdminURL } from 'payload/shared'
import type { ReactNode } from 'react'
import { tv } from 'tailwind-variants'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { ACCOUNT_TABS, type AccountTabId, accountViewPath, parseAccountTabFromPath } from '../tabs'

const componentStyles = tv({
  slots: { accountUserAdminTabs: 'tabs-field__tab-button' },
  variants: {
    active: {
      true: { accountUserAdminTabs: 'tabs-field__tab-button--active' },
    },
  },
})()

type Props = {
  active?: AccountTabId
  children: ReactNode
}

/** Same DOM as Payload `tabs` field on users edit (`access-user-admin-tabs`). */
export function AccountUserAdminTabs({ active: activeFallback, children }: Props) {
  const { t } = useAccessSuiteTranslation()
  const pathname = usePathname()
  const { config } = useConfig()
  const adminRoute = config?.routes?.admin ?? '/admin'

  const tabs = ACCOUNT_TABS
  const activeTab = parseAccountTabFromPath(pathname, adminRoute) ?? activeFallback
  if (!activeTab || !tabs.some((tab) => tab.id === activeTab)) return null

  return (
    <div className='field-type access-user-admin-tabs tabs-field'>
      <div className='tabs-field__tabs-wrap'>
        <div className='tabs-field__tabs'>
          {tabs.map((tab) => {
            const active = tab.id === activeTab
            return (
              <Link
                aria-current={active ? 'page' : undefined}
                className={componentStyles.accountUserAdminTabs({
                  active: Boolean(active),
                })}
                href={formatAdminURL({
                  adminRoute: adminRoute as `/${string}`,
                  path: accountViewPath(tab.id) as `/${string}`,
                })}
                key={tab.id}
              >
                {t(tab.labelKey)}
              </Link>
            )
          })}
        </div>
      </div>
      <div className='tabs-field__content-wrap'>
        <div className='tabs-field__tab'>
          <div className='render-fields'>{children}</div>
        </div>
      </div>
    </div>
  )
}
