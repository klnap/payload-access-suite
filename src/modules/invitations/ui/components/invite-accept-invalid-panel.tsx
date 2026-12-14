'use client'

import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { GuestPage } from '../../../../shared/ui/guest/guest-page'

/** Login path under the admin route; `/` means the host serves the Admin at the root. */
export function adminLoginPath(adminRoute: string): string {
  return `${adminRoute === '/' ? '' : adminRoute.replace(/\/$/, '')}/login`
}

export function InviteAcceptInvalidPanel({ adminRoute }: { adminRoute: string }) {
  const { t } = useAccessSuiteTranslation()
  return (
    <GuestPage>
      <GuestPage.Header>
        <GuestPage.Title>{t('accessSuite:views:inviteAccept:unavailableTitle')}</GuestPage.Title>
        <GuestPage.Description role='alert'>
          {t('accessSuite:views:inviteAccept:invalid')}
        </GuestPage.Description>
      </GuestPage.Header>
      <GuestPage.Back href={adminLoginPath(adminRoute)}>
        {t('accessSuite:views:inviteAccept:signIn')}
      </GuestPage.Back>
    </GuestPage>
  )
}
