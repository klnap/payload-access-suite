'use client'

import { toast } from '@payloadcms/ui'
import type { PasswordEmailKind } from '../http/password-email-request'
import type { TranslationKey } from '../i18n/t-access-suite'

type Translate = (key: TranslationKey) => string

/** Runs a password-email request and reports its outcome as a toast; the request's own error text is never shown. */
export async function notifyPasswordEmailRequest(
  t: Translate,
  request: () => Promise<{ kind: PasswordEmailKind }>
): Promise<void> {
  try {
    const result = await request()
    toast.success(
      result.kind === 'set'
        ? t('accessSuite:rbac:sendSetPasswordSent')
        : t('accessSuite:rbac:sendResetPasswordSent')
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : ''
    toast.error(
      message.includes('inactive')
        ? t('accessSuite:rbac:sendResetPasswordInactive')
        : t('accessSuite:rbac:sendResetPasswordFailed')
    )
  }
}
