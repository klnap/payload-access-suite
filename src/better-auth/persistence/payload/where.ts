import type { CleanedWhere } from '@better-auth/core/db/adapter'
import type { Where } from 'payload'

/**
 * Operators the Auth Store adapter supports. Better Auth's own code only uses these. Anything else
 * (`contains`, `starts_with`, `ends_with`, insensitive matching) has no exact Payload equivalent, so
 * it is refused instead of returning different rows than the caller asked for.
 */
const PAYLOAD_OPERATOR = {
  eq: 'equals',
  ne: 'not_equals',
  lt: 'less_than',
  lte: 'less_than_equal',
  gt: 'greater_than',
  gte: 'greater_than_equal',
  in: 'in',
  not_in: 'not_in',
} as const

type SupportedOperator = keyof typeof PAYLOAD_OPERATOR

export class UnsupportedAuthStoreQuery extends Error {
  constructor(detail: string) {
    super(`payload-access-suite Auth Store: unsupported Better Auth query (${detail})`)
    this.name = 'UnsupportedAuthStoreQuery'
  }
}

function toValue(value: CleanedWhere['value']): unknown {
  return value instanceof Date ? value.toISOString() : value
}

function toCondition(clause: CleanedWhere): Where {
  const operator = clause.operator
  if (!(operator in PAYLOAD_OPERATOR)) {
    throw new UnsupportedAuthStoreQuery(`operator "${operator}" on "${clause.field}"`)
  }
  if (clause.mode === 'insensitive') {
    throw new UnsupportedAuthStoreQuery(`insensitive match on "${clause.field}"`)
  }
  const op = PAYLOAD_OPERATOR[operator as SupportedOperator]
  const value = Array.isArray(clause.value)
    ? clause.value.map((v) => toValue(v as CleanedWhere['value']))
    : toValue(clause.value)
  return { [clause.field]: { [op]: value } }
}

/**
 * Better Auth combines clauses as `(every AND clause) AND (any OR clause)`: clauses without a
 * connector or with `AND` are all required, clauses with `OR` form one alternative group.
 */
export function toPayloadWhere(clauses: readonly CleanedWhere[] | undefined): Where {
  if (!clauses || clauses.length === 0) return {}
  const all: Where[] = []
  const any: Where[] = []
  for (const clause of clauses) {
    ;(clause.connector === 'OR' ? any : all).push(toCondition(clause))
  }
  if (any.length > 0) all.push({ or: any })
  return all.length === 1 ? (all[0] as Where) : { and: all }
}
