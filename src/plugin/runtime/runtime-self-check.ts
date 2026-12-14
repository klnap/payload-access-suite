import type { Payload } from 'payload'
import { resolveUsersSlugFromPayload } from '../../payload/collections/resolve-users-slug'

/**
 * Contract §22 — ANY failure → process MUST NOT run degraded.
 */
export async function assertRuntimeSelfCheck(args: {
  payload: Payload
  usersSlug?: string
  publishTargets?: readonly string[]
}): Promise<void> {
  const usersSlug = args.usersSlug ?? resolveUsersSlugFromPayload(args.payload)

  const adapter = args.payload.db as {
    drizzle?: unknown
    tables?: unknown
  }
  // The Auth Store claims and counters run on the adapter's Drizzle handle and generated tables.
  // They are adapter internals, so fail with a clear message when a Payload upgrade moves them.
  if (!adapter.drizzle || !adapter.tables) {
    throw new Error(
      'payload-access-suite: needs @payloadcms/db-postgres (payload.db.drizzle and payload.db.tables are missing)'
    )
  }
  // `invitations` exists only while that module is on; the plugin registers it, so absence is valid.
  const required = [usersSlug, 'roles']
  const checked = args.payload.collections.invitations ? [...required, 'invitations'] : required
  for (const slug of checked) {
    const col = args.payload.collections[slug]
    if (!col) {
      throw new Error(`payload-access-suite: missing collection ${slug}`)
    }
    const versions = (col.config as { versions?: unknown }).versions
    if (versions !== false && versions != null) {
      throw new Error(`payload-access-suite: ${slug} MUST have versions: false`)
    }
  }

  const users = args.payload.collections[usersSlug]?.config
  const fieldNames = new Set<string>()
  for (const f of users?.fields ?? []) {
    if (f && typeof f === 'object' && 'name' in f && typeof f.name === 'string') {
      fieldNames.add(f.name)
    }
  }
  if (fieldNames.has('role')) {
    throw new Error('payload-access-suite: users must not define field "role" — use "roles"')
  }
  for (const req of [
    'firstName',
    'lastName',
    'roles',
    'provisioningStatus',
    'provisioningOperationId',
    'isActive',
    'email',
  ]) {
    if (!fieldNames.has(req)) {
      throw new Error(`payload-access-suite: users missing field ${req}`)
    }
  }

  const targets = args.publishTargets ?? []
  for (const slug of targets) {
    const col = args.payload.collections[slug]
    if (!col) {
      throw new Error(`payload-access-suite: publishTarget ${slug} not found`)
    }
    if ((col.config as { versions?: unknown }).versions !== false) {
      throw new Error(`payload-access-suite: publishTarget ${slug} MUST versions:false`)
    }
  }

  // Postgres erases transactionOptions: false from the runtime adapter; probe its public API instead.
  const transactionID = await args.payload.db.beginTransaction()
  if (transactionID == null) {
    throw new Error(
      'payload-access-suite: Better Auth requires Payload transaction support; beginTransaction() returned no transaction ID'
    )
  }
  await args.payload.db.rollbackTransaction(transactionID)
}
