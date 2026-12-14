import type { Payload } from 'payload'
import { readAccessSuiteApi } from '../../../payload/context/access-suite-surface'
import type { UserAuthAccountInsights } from '../../users/index'
import { loadUserAuthAccountInsights } from '../../users/index'

const EMPTY_INSIGHTS: UserAuthAccountInsights = {
  hasPassword: false,
  lastLoginAt: null,
}

/** Account views — same data as users `authAccountInsights` afterRead (no `api` indirection). */
export async function loadAccountAuthInsights(
  payload: Payload,
  userId: string
): Promise<UserAuthAccountInsights> {
  const api = readAccessSuiteApi(payload)
  if (!api) return EMPTY_INSIGHTS

  const apiInsights = api.users.getAuthAccountInsights
  if (typeof apiInsights === 'function') {
    return apiInsights({ userId })
  }

  try {
    return await loadUserAuthAccountInsights({ payload, userId })
  } catch {
    const hasPassword = await api.users.hasPasswordLogin({ userId })
    return { ...EMPTY_INSIGHTS, hasPassword }
  }
}
