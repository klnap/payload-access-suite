'use client'

import { useTranslation } from '@payloadcms/ui'
import type { TranslationKey } from './t-access-suite'

/** Payload `t()` plus merged `accessSuite:rbac:*` keys from plugin i18n. */
export function useAccessSuiteTranslation() {
  return useTranslation<Record<string, unknown>, TranslationKey>()
}
