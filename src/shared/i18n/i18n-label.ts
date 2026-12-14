import type { LabelFunction } from 'payload'
import type { TranslationKey } from './t-access-suite'

/** Payload admin label/tab resolver — use instead of hardcoded strings in collection config. */
export function i18n(key: TranslationKey): LabelFunction {
  return ({ t }) => t(key as never)
}
