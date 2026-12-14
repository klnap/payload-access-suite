import { createHash } from 'node:crypto'

export function provisioningOperationId(kind: 'key' | 'id', value: string): string {
  const digest = createHash('sha256').update(value).digest('hex')
  return `v2:${kind}:${digest}`
}

export function provisioningRequestHash(args: {
  email: string
  firstName: string
  lastName: string
  roleIds: readonly string[]
  /** Digest of the application data, when there is any. */
  dataDigest?: string
}): string {
  const roles = args.roleIds.toSorted((a, b) => a.localeCompare(b)).join(',')
  return createHash('sha256')
    .update(
      JSON.stringify({
        email: args.email,
        firstName: args.firstName,
        lastName: args.lastName,
        roles,
        ...(args.dataDigest ? { data: args.dataDigest } : {}),
      })
    )
    .digest('hex')
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => [key, canonical(item)])
    )
  }
  return value
}

/** Stable digest of application data, so an idempotent retry with different data is a conflict. */
export function userDataDigest(data: Record<string, unknown>): string {
  return createHash('sha256')
    .update(JSON.stringify(canonical(data)))
    .digest('hex')
}
