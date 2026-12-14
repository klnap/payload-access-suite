/** Payload `t()` keys for Access Suite RBAC UI copy (`accessSuite:rbac:*` → `translations.accessSuite.rbac`). */
const RBAC_I18N_NS = 'accessSuite:rbac'

/** Guest authentication views: `accessSuite:views:<view>:<key>` → `translations.accessSuite.views.<view>.<key>`. */
const VIEWS_I18N_NS = 'accessSuite:views'

const EMAIL_I18N_NS = 'accessSuite:email'

type RbacTranslationKey = `${typeof RBAC_I18N_NS}:${string}`

type ViewsTranslationKey = `${typeof VIEWS_I18N_NS}:${string}`

export type EmailTranslationKey = `${typeof EMAIL_I18N_NS}:${string}`

/** All Access Suite plugin translation keys (extend when adding `accessSuite:<module>:*` namespaces). */
export type TranslationKey = RbacTranslationKey | ViewsTranslationKey | EmailTranslationKey

export function tAccessSuite(
  t: unknown,
  key: TranslationKey,
  options?: Record<string, string | number>
): string {
  const fn = t as (key: string, options?: Record<string, string | number>) => string
  return fn(key, options)
}
