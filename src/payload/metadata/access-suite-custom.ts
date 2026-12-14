import type { NormalizedRbacRegisterItem } from '../../core/rbac/register-model'

type AccessSuiteLoginCustom = {
  loginOtp?: boolean
}

/** `config.custom.accessSuite` — runtime plugin flags (not i18n). */
export type AccessSuiteCustom = {
  login?: AccessSuiteLoginCustom
  register?: NormalizedRbacRegisterItem[]
}

export function readAccessSuiteCustom(
  custom: Record<string, unknown> | undefined
): AccessSuiteCustom | undefined {
  const value = custom?.accessSuite
  if (!value || typeof value !== 'object') return undefined
  return value as AccessSuiteCustom
}
