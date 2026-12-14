'use client'

import { SetStepNav, useConfig } from '@payloadcms/ui'
import { useAccessSuiteTranslation } from '../../../shared/i18n/use-access-suite-translation'
import { accountRouteLabels, buildAccountStepNav } from './account-route-meta'
import type { AccountTabId } from './tabs'

type Props = {
  active: AccountTabId
}

export function AccountStepNav({ active }: Props) {
  const { t } = useAccessSuiteTranslation()
  const { config } = useConfig()
  const adminRoute = config?.routes?.admin ?? '/admin'
  const labels = accountRouteLabels(active, t)
  const nav = buildAccountStepNav(active, labels, adminRoute)

  return <SetStepNav nav={nav} />
}
