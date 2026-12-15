import { toast, useAuth } from '@payloadcms/ui'
import { useEffect } from 'react'
import { useAccessSuiteTranslation } from '../i18n/use-access-suite-translation'

const key = 'access-suite:auth-outcome'

// Like Payload's Edit view, defer success until after the hard navigation.
// Store only a fixed event name, never a message, identity or credential.
export function redirectAfterAuth(url: string, outcome: 'signed-in' | 'revoked') {
  try {
    sessionStorage.setItem(key, outcome)
  } catch {
    // Storage is optional and must never prevent navigation.
  }
  window.location.assign(url)
}

export function useAuthRedirectToast() {
  const { user } = useAuth()
  const { t } = useAccessSuiteTranslation()
  useEffect(() => {
    let outcome: string | null
    try {
      outcome = sessionStorage.getItem(key)
      if (!outcome) return
      sessionStorage.removeItem(key)
    } catch {
      return
    }
    // RootProvider mounts its sibling ToastContainer after the admin providers.
    queueMicrotask(() => {
      if (outcome === 'signed-in' && user) toast.success(t('accessSuite:views:login:signedIn'))
      if (outcome === 'revoked' && !user) toast.success(t('accessSuite:rbac:sessionRevoked'))
    })
  }, [t, user])
}
