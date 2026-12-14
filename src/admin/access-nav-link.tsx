'use client'

import { Link, useAuth, useConfig, usePreferences } from '@payloadcms/ui'
import { usePathname } from 'next/navigation'
import { formatAdminURL } from 'payload/shared'
import { Fragment, useEffect, useState } from 'react'
import { useAccessSuiteTranslation } from '../shared/i18n/use-access-suite-translation'
import {
  ACCESS_TAB_PREF_KEY,
  type AccessTab,
  accessCollectionListPath,
  accessCollectionSlug,
  isAccessTab,
  parseAccessTabFromPath,
} from '../shared/paths/access-paths'

function accessTabsForUser(
  permissions: { collections?: Record<string, { read?: boolean }> } | null | undefined,
  invitationsEnabled: boolean,
  usersSlug: string
): AccessTab[] {
  const tabs: AccessTab[] = ['users', 'roles']
  if (invitationsEnabled) tabs.splice(1, 0, 'invitations')
  return tabs.filter(
    (tab) => permissions?.collections?.[accessCollectionSlug(tab, usersSlug)]?.read
  )
}

export function AccessNavLink() {
  const pathname = usePathname()
  const { permissions } = useAuth()
  const { t } = useAccessSuiteTranslation()
  const { config } = useConfig()
  const { getPreference } = usePreferences()
  const adminRoute = config?.routes?.admin ?? '/admin'
  const usersSlug = config?.admin?.user ?? 'users'
  const invitationsEnabled = config?.collections?.some((c) => c.slug === 'invitations') ?? false
  const readableTabs = accessTabsForUser(permissions, invitationsEnabled, usersSlug)
  const hasTabs = readableTabs.length > 0
  const [preferredTab, setPreferredTab] = useState<AccessTab | null>(null)
  useEffect(() => {
    if (!hasTabs) return
    void getPreference(ACCESS_TAB_PREF_KEY).then((pref) =>
      setPreferredTab(isAccessTab(pref) ? pref : null)
    )
  }, [getPreference, hasTabs])
  const tab = preferredTab && readableTabs.includes(preferredTab) ? preferredTab : readableTabs[0]
  const href = formatAdminURL({
    adminRoute,
    path: accessCollectionListPath(tab ?? 'users', usersSlug),
  })
  if (readableTabs.length === 0) return null
  const currentView = parseAccessTabFromPath(pathname, adminRoute, usersSlug)
  const isActive = currentView !== null && readableTabs.includes(currentView)
  const Label = (
    <Fragment>
      {isActive ? <div className='nav__link-indicator' /> : null}
      <span className='nav__link-label'>{t('accessSuite:rbac:accessNav')}</span>
    </Fragment>
  )
  if (isActive) {
    return (
      <div className='nav__link' id='nav-access'>
        {Label}
      </div>
    )
  }
  return (
    <Link className='nav__link' href={href} id='nav-access' prefetch={false}>
      {Label}
    </Link>
  )
}
