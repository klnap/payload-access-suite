import type { TranslationKey } from '../shared/i18n/t-access-suite'
import { accessSuiteTranslations } from '../shared/i18n/translations'

const enRbac = accessSuiteTranslations.en.accessSuite.rbac as Record<string, string>

/**
 * Plain string for `admin.components.views.*.meta.title`.
 * Payload Next `generateCustomViewMetadata` spreads meta without resolving `LabelFunction`.
 */
export function adminViewMetaTitleEn(key: TranslationKey): string {
  const suffix = key.slice('accessSuite:rbac:'.length)
  const value = enRbac[suffix]
  if (!value) {
    throw new Error(`adminViewMetaTitleEn: missing en.accessSuite.rbac.${suffix}`)
  }
  return value
}
