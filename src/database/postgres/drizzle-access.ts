import { sql } from 'drizzle-orm'
import { APIError, type Payload, type PayloadRequest } from 'payload'

/**
 * Narrow view of the Drizzle handle Payload's Postgres adapter exposes. Access Suite needs it only for the
 * few statements the Local API cannot express atomically (claim-and-delete, counters, upserts).
 */
export type PayloadDrizzle = {
  select: (...args: unknown[]) => any
  insert: (...args: unknown[]) => any
  update: (...args: unknown[]) => any
  delete: (...args: unknown[]) => any
  execute: (...args: unknown[]) => Promise<unknown>
  transaction: <R>(callback: (tx: PayloadDrizzle) => Promise<R>) => Promise<R>
}

type DatabaseAdapter = {
  drizzle: PayloadDrizzle
  sessions?: Record<string, { db: PayloadDrizzle } | undefined>
  tables?: Record<string, Record<string, unknown>>
  tableNameMap?: Map<string, string>
}

const snake = (slug: string) => slug.replace(/-/g, '_')

function tableName(payload: Payload, slug: string): string {
  const adapter = payload.db as unknown as DatabaseAdapter
  return adapter.tableNameMap?.get(snake(slug)) ?? snake(slug)
}

/** The collection's SQL table name as a quoted identifier, for the raw statements Drizzle cannot express. */
export function quotedTableName(payload: Payload, slug: string): string {
  return `"${tableName(payload, slug).replaceAll('"', '""')}"`
}

/** The Drizzle handle of an open Payload transaction, or the shared one. */
export function payloadDrizzle(payload: Payload, transactionID?: string | number): PayloadDrizzle {
  const adapter = payload.db as unknown as DatabaseAdapter
  const open =
    transactionID === undefined ? undefined : adapter.sessions?.[String(transactionID)]?.db
  return open ?? adapter.drizzle
}

/** Drizzle table object of a collection, as Payload generated it from the config. */
export function payloadTable(payload: Payload, slug: string): Record<string, unknown> {
  const adapter = payload.db as unknown as DatabaseAdapter
  const table = adapter.tables?.[tableName(payload, slug)]
  if (!table) throw new Error(`payload-access-suite: no table for collection "${slug}"`)
  return table
}

/**
 * Take a transaction-scoped advisory lock inside the request's own transaction, held until it commits. Used by
 * `beforeOperation` hooks, before access and before the original document is read.
 */
export async function lockInRequestTransaction(
  req: PayloadRequest,
  key: string,
  missingTransactionMessage: string,
  requireReadCommitted = false
): Promise<void> {
  const transactionID = await req.transactionID
  if (transactionID == null) throw new APIError(missingTransactionMessage, 500)
  const tx = (req.payload.db as unknown as DatabaseAdapter).sessions?.[String(transactionID)]?.db
  if (!tx) throw new APIError(missingTransactionMessage, 500)
  if (requireReadCommitted) {
    // At higher isolation levels the lock statement can establish a stale transaction snapshot.
    const result = (await tx.execute(sql`SHOW transaction_isolation`)) as {
      rows: { transaction_isolation: string }[]
    }
    if (result.rows[0]?.transaction_isolation !== 'read committed') {
      throw new APIError('Super Admin lifecycle operations require READ COMMITTED isolation', 500)
    }
  }
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${key}::bigint)`)
}
