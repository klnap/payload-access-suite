import type { AdminViewServerProps } from 'payload'
import type { UserAuthAccountInsights } from '../../users/index'
import { canChangeAccountPassword } from '../ui/can-change-account-password'
import type { AccountOverviewData } from '../ui/components/account-overview-panel'
import { loadAccountAuthInsights } from './load-account-auth-insights'
import { requireAccountUser } from './require-account-user'

function formatMemberSince(value: unknown): string {
  if (!value) return '—'
  const iso = typeof value === 'string' ? value : value instanceof Date ? value.toISOString() : ''
  if (!iso) return '—'
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'long' }).format(new Date(iso))
  } catch {
    return iso
  }
}

export type AccountLanguageOption = { label: string; value: string }

/** Admin UI languages come from Payload `i18n.supportedLanguages` only (`initPageResult.languageOptions`). */
export function resolveAccountLanguageOptions(
  initOptions: AccountLanguageOption[]
): AccountLanguageOption[] {
  return initOptions
}

export type AccountOverviewContext = {
  authInsights: UserAuthAccountInsights
  data: AccountOverviewData
  languageOptions: AccountLanguageOption[]
  /** Present when the account may change its password (email + password sign-in). */
  passwordChange: { email: string } | null
}

export async function loadAccountOverviewContext(
  props: AdminViewServerProps
): Promise<AccountOverviewContext> {
  const user = requireAccountUser(props)
  const { req } = props.initPageResult
  const { payload } = req
  const usersSlug =
    typeof payload.config.admin?.user === 'string' ? payload.config.admin.user : 'users'

  const doc = await payload.findByID({
    collection: usersSlug,
    id: user.id,
    depth: 0,
    req,
    overrideAccess: false,
  })

  const roleLabelsRaw = (doc as { roleLabels?: unknown }).roleLabels
  const roleLabels = typeof roleLabelsRaw === 'string' ? roleLabelsRaw : ''

  const firstName = String((doc as { firstName?: string }).firstName ?? '')
  const lastName = String((doc as { lastName?: string }).lastName ?? '')
  const email = String((doc as { email?: string }).email ?? '')

  const data: AccountOverviewData = {
    firstName,
    lastName,
    email,
    roleLabels,
    memberSince: formatMemberSince((doc as { createdAt?: unknown }).createdAt),
  }

  const languageOptions = resolveAccountLanguageOptions(
    (props.initPageResult.languageOptions ?? []).map((option) => {
      const raw = option as { code?: string; label?: string; value?: string }
      const value = raw.code ?? raw.value ?? ''
      return { label: String(raw.label ?? value), value: String(value) }
    })
  )

  const authInsights = await loadAccountAuthInsights(payload, String(user.id))

  const passwordChange = canChangeAccountPassword({
    emailAndPassword: true,
    hasPassword: authInsights.hasPassword,
  })
    ? { email }
    : null

  return { authInsights, data, languageOptions, passwordChange }
}
