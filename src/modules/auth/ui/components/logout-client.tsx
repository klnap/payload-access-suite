'use client'

import { Button, toast, useAuth, useRouteTransition } from '@payloadcms/ui'
import { useRouter } from 'next/navigation.js'
import { formatAdminURL } from 'payload/shared'
import { useEffect, useRef, useState } from 'react'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { GuestPage } from '../../../../shared/ui/guest/guest-page'
import { runSignOut } from '../run-sign-out'

type Props = {
  adminRoute: string
  inactivity?: boolean
  redirect?: string | string[]
}

/** BA sign-out (session cookie), then clear Payload client state — no `/users/logout` (local JWT off). */
export function LogoutClient({ adminRoute, inactivity, redirect }: Props) {
  const { setUser, user } = useAuth()
  const { startRouteTransition } = useRouteTransition()
  const { t: accessSuiteT } = useAccessSuiteTranslation()
  const router = useRouter()
  const ran = useRef(false)
  const [failed, setFailed] = useState(false)

  const redirectParam = Array.isArray(redirect) ? redirect[0] : redirect
  const loginRoute = formatAdminURL({
    adminRoute: adminRoute as `/${string}`,
    path: `/login${
      inactivity && redirectParam ? `?redirect=${encodeURIComponent(redirectParam)}` : ''
    }` as `/${string}`,
  })

  const isLoggedIn = Boolean(user?.id)

  useEffect(() => {
    if (ran.current) return
    ran.current = true

    void (async () => {
      try {
        await runSignOut()
      } catch {
        setFailed(true)
        return
      }
      setUser(null)

      if (isLoggedIn && !inactivity) {
        toast.success(accessSuiteT('accessSuite:views:common:loggedOutSuccessfully'))
      }

      startRouteTransition(() => router.push(loginRoute))
    })()
  }, [accessSuiteT, inactivity, isLoggedIn, loginRoute, router, setUser, startRouteTransition])

  if (failed) {
    return (
      <GuestPage>
        <GuestPage.Header>
          <GuestPage.Title>{accessSuiteT('accessSuite:views:common:logOut')}</GuestPage.Title>
          <GuestPage.Description role='alert'>
            {accessSuiteT('accessSuite:views:common:genericError')}
          </GuestPage.Description>
        </GuestPage.Header>
        <GuestPage.Content>
          <Button onClick={() => window.location.reload()}>
            {accessSuiteT('accessSuite:views:common:logOut')}
          </Button>
        </GuestPage.Content>
      </GuestPage>
    )
  }

  if (!isLoggedIn && inactivity) {
    return (
      <GuestPage>
        <GuestPage.Header>
          <GuestPage.Title>
            {accessSuiteT('accessSuite:rbac:adminViewTitleSessionEnded')}
          </GuestPage.Title>
          <GuestPage.Description>
            {accessSuiteT('accessSuite:views:sessionEnded:description')}
          </GuestPage.Description>
        </GuestPage.Header>
        <GuestPage.Content>
          <Button el='link' size='large' url={loginRoute}>
            {accessSuiteT('accessSuite:views:login:submit')}
          </Button>
        </GuestPage.Content>
      </GuestPage>
    )
  }

  return (
    <GuestPage>
      <GuestPage.Header>
        <GuestPage.Title>{accessSuiteT('accessSuite:views:common:loggingOut')}</GuestPage.Title>
      </GuestPage.Header>
      <span className='access-guest-sr-only' role='status'>
        {accessSuiteT('accessSuite:views:common:loggingOut')}
      </span>
    </GuestPage>
  )
}
