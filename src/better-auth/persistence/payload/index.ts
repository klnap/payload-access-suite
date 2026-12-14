import {
  type CleanedWhere,
  type CustomAdapter,
  createAdapterFactory,
  type DBAdapter,
} from '@better-auth/core/db/adapter'
import type { BetterAuthOptions } from 'better-auth'
import {
  and,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
  type SQL,
  sql,
} from 'drizzle-orm'
import type { Payload, Where } from 'payload'
import { personDisplayName } from '../../../core/identity/person-name'
import {
  type PayloadDrizzle,
  payloadDrizzle,
  payloadTable,
} from '../../../database/postgres/drizzle-access'
import { authStoreSlug } from './auth-store-collections'
import { stripOwnedId } from './create-data'
import { toPayloadWhere, UnsupportedAuthStoreQuery } from './where'

/** Fields Better Auth reads from `users`; keeps unrelated afterRead hooks off the sign-in path. */
const USER_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  emailVerified: true,
  twoFactorEnabled: true,
  createdAt: true,
  updatedAt: true,
} as const

function withDerivedName(row: Row): Row {
  const { firstName: _first, lastName: _last, ...rest } = row
  return { ...rest, name: personDisplayName(row) }
}

/** The only `users` fields Better Auth may change. Everything else goes through Access Suite services. */
const USER_WRITABLE = new Set(['emailVerified', 'twoFactorEnabled', 'updatedAt'])

type Row = Record<string, unknown>
type TransactionAdapter = {
  beginTransaction: () => Promise<string | number | null>
  commitTransaction: (id: string | number) => Promise<void>
  rollbackTransaction: (id: string | number) => Promise<void>
}

type AdapterArgs = {
  payload: Payload
  usersSlug: string
  /** Set while running inside a Better Auth transaction. */
  transactionID?: string | number
}

function collectionFor(model: string, usersSlug: string): string {
  if (model === 'user') return usersSlug
  if (model === 'rateLimit') {
    throw new UnsupportedAuthStoreQuery('the built-in rate limiter is replaced by customStorage')
  }
  return authStoreSlug(model)
}

function selectFor(model: string, select?: string[]) {
  if (model !== 'user') {
    return select?.length ? Object.fromEntries(select.map((f) => [f, true])) : undefined
  }
  return USER_SELECT
}

function assertUserWrite(operation: string, data: Row) {
  for (const key of Object.keys(data)) {
    if (!USER_WRITABLE.has(key)) {
      throw new UnsupportedAuthStoreQuery(`${operation} of users.${key} by Better Auth`)
    }
  }
}

function toPlainValue(value: unknown): unknown {
  return value instanceof Date ? value.toISOString() : value
}

function plainData(data: Row): Row {
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, toPlainValue(value)]))
}
function drizzleCondition(table: Record<string, unknown>, clauses: readonly CleanedWhere[]) {
  // An empty where would claim or increment an arbitrary row. Better Auth never sends one.
  if (clauses.length === 0) throw new UnsupportedAuthStoreQuery('empty where on a claim')
  const column = (field: string) => {
    const col = table[field]
    if (!col) throw new UnsupportedAuthStoreQuery(`unknown column "${field}"`)
    return col as never
  }
  const condition = (clause: CleanedWhere): SQL => {
    const col = column(clause.field)
    if (clause.mode === 'insensitive') {
      throw new UnsupportedAuthStoreQuery(`insensitive match on "${clause.field}"`)
    }
    const value = Array.isArray(clause.value)
      ? clause.value.map(toPlainValue)
      : toPlainValue(clause.value)
    switch (clause.operator) {
      case 'eq':
        return (value === null ? isNull(col) : eq(col, value as never)) as SQL
      case 'ne':
        return (value === null ? isNotNull(col) : ne(col, value as never)) as SQL
      case 'lt':
        return lt(col, value as never) as SQL
      case 'lte':
        return lte(col, value as never) as SQL
      case 'gt':
        return gt(col, value as never) as SQL
      case 'gte':
        return gte(col, value as never) as SQL
      case 'in':
        return inArray(col, value as never[]) as SQL
      case 'not_in':
        return notInArray(col, value as never[]) as SQL
      default:
        throw new UnsupportedAuthStoreQuery(`operator "${clause.operator}" on "${clause.field}"`)
    }
  }
  const all = clauses.filter((c) => c.connector !== 'OR').map(condition)
  const any = clauses.filter((c) => c.connector === 'OR').map(condition)
  return and(...all, any.length > 0 ? or(...any) : undefined) as SQL
}

// `options` is typed loosely: `better-auth` and `@better-auth/core` each ship their own option types.
function buildAdapter(args: AdapterArgs, options: unknown): DBAdapter {
  const { payload, usersSlug, transactionID } = args
  const dbAdapter = payload.db as unknown as TransactionAdapter
  const req = transactionID === undefined ? undefined : ({ transactionID } as never)

  /** Runs `fn` on the open Better Auth transaction, or on a short transaction of its own. */
  const atomically = async <R>(fn: (db: PayloadDrizzle) => Promise<R>): Promise<R> => {
    const open = payloadDrizzle(payload, transactionID)
    return transactionID !== undefined ? fn(open) : open.transaction(fn)
  }

  const findRows = async (
    model: string,
    where: CleanedWhere[] | undefined,
    limit: number,
    select?: string[],
    sortBy?: { field: string; direction: 'asc' | 'desc' },
    offset = 0
  ): Promise<Row[]> => {
    const collection = collectionFor(model, usersSlug)
    const query = toPayloadWhere(where)
    const sort = sortBy ? `${sortBy.direction === 'desc' ? '-' : ''}${sortBy.field}` : undefined
    // Payload pages by whole pages; fetch from the start and slice so any offset is exact.
    const found = await payload.find({
      collection: collection as never,
      where: query as Where,
      limit: offset + limit,
      depth: 0,
      pagination: false,
      overrideAccess: true,
      sort,
      select: selectFor(model, select) as never,
      req,
    })
    const rows = (found.docs as Row[]).slice(offset, offset + limit)
    // Better Auth's `name` is derived from the authoritative Payload identity; it is never stored or writable.
    return model === 'user' ? rows.map(withDerivedName) : rows
  }

  const custom: CustomAdapter = {
    async create({ model, data }) {
      if (model === 'user') {
        throw new UnsupportedAuthStoreQuery('creating users through Better Auth')
      }
      const collection = collectionFor(model, usersSlug)
      const created = await payload.create({
        collection: collection as never,
        data: stripOwnedId(payload, collection, plainData(data)) as never,
        depth: 0,
        overrideAccess: true,
        req,
      })
      return created as never
    },

    async update({ model, where, update }) {
      const data = plainData(update as Row)
      const rows = await findRows(model, where, 1)
      const row = rows[0]
      if (!row) return null
      const id = String(row.id)

      if (model === 'user') {
        assertUserWrite('update', data)
        // System flags on the user row, written directly: a Local API update validates the whole
        // document, and `roles` is required, so a partial update that omits it fails.
        const table = payloadTable(payload, usersSlug)
        const values: Row = { updatedAt: sql`now()` }
        for (const field of ['emailVerified', 'twoFactorEnabled']) {
          if (field in data) values[field] = data[field]
        }
        const [updated] = await payloadDrizzle(payload, transactionID)
          .update(table)
          .set(values)
          .where(eq(table.id as never, id as never))
          .returning()
        return (updated ? withDerivedName(updated as Row) : null) as never
      }

      const updated = await payload.update({
        collection: collectionFor(model, usersSlug) as never,
        id,
        data: data as never,
        depth: 0,
        overrideAccess: true,
        req,
      })
      return updated as never
    },

    async updateMany({ model, where, update }) {
      if (model === 'user') throw new UnsupportedAuthStoreQuery('updating many users')
      const result = await payload.update({
        collection: collectionFor(model, usersSlug) as never,
        where: toPayloadWhere(where) as Where,
        data: plainData(update as Row) as never,
        depth: 0,
        overrideAccess: true,
        req,
      })
      return result.docs.length
    },

    async findOne({ model, where, select, join }) {
      if (join) throw new UnsupportedAuthStoreQuery('join')
      const rows = await findRows(model, where, 1, select)
      return (rows[0] ?? null) as never
    },

    async findMany({ model, where, limit, select, sortBy, offset, join }) {
      if (join) throw new UnsupportedAuthStoreQuery('join')
      return (await findRows(model, where, limit, select, sortBy, offset)) as never
    },

    async delete({ model, where }) {
      if (model === 'user')
        throw new UnsupportedAuthStoreQuery('deleting users through Better Auth')
      await payload.delete({
        collection: collectionFor(model, usersSlug) as never,
        where: toPayloadWhere(where) as Where,
        depth: 0,
        overrideAccess: true,
        req,
      })
    },

    async deleteMany({ model, where }) {
      if (model === 'user')
        throw new UnsupportedAuthStoreQuery('deleting users through Better Auth')
      const result = await payload.delete({
        collection: collectionFor(model, usersSlug) as never,
        where: toPayloadWhere(where) as Where,
        depth: 0,
        overrideAccess: true,
        req,
      })
      return result.docs.length
    },

    async count({ model, where }) {
      const result = await payload.count({
        collection: collectionFor(model, usersSlug) as never,
        where: toPayloadWhere(where) as Where,
        overrideAccess: true,
        req,
      })
      return result.totalDocs
    },

    /** Claim-and-delete in one statement, so a single-use token can be redeemed only once. */
    async consumeOne({ model, where }) {
      if (model === 'user') throw new UnsupportedAuthStoreQuery('consuming users')
      const table = payloadTable(payload, collectionFor(model, usersSlug))
      const condition = drizzleCondition(table, where)
      return atomically(async (db) => {
        const claimed = await db
          .select({ id: table.id })
          .from(table)
          .where(condition)
          .limit(1)
          .for('update')
        const id = (claimed as Row[])[0]?.id
        if (id === undefined) return null
        const [removed] = await db
          .delete(table)
          .where(eq(table.id as never, id as never))
          .returning()
        return (removed ?? null) as never
      })
    },

    /** Atomic counter update (for example failed two-factor attempts). */
    async incrementOne({ model, where, increment, set }) {
      if (model === 'user') throw new UnsupportedAuthStoreQuery('incrementing users')
      const table = payloadTable(payload, collectionFor(model, usersSlug))
      const condition = drizzleCondition(table, where)
      return atomically(async (db) => {
        const claimed = await db
          .select({ id: table.id })
          .from(table)
          .where(condition)
          .limit(1)
          .for('update')
        const id = (claimed as Row[])[0]?.id
        if (id === undefined) return null
        const values: Row = { ...plainData(set ?? {}) }
        for (const [field, by] of Object.entries(increment)) {
          const col = table[field]
          if (!col) throw new UnsupportedAuthStoreQuery(`unknown column "${field}"`)
          values[field] = sql`coalesce(${col as never}, 0) + ${by}`
        }
        const [updated] = await db
          .update(table)
          .set(values)
          .where(eq(table.id as never, id as never))
          .returning()
        return (updated ?? null) as never
      })
    },
  }

  const factory = createAdapterFactory({
    config: {
      adapterId: 'payload-access-suite',
      adapterName: 'Payload Local API',
      supportsJSON: true,
      supportsDates: false,
      supportsBooleans: true,
      supportsArrays: false,
      supportsNumericIds: false,
      supportsUUIDs: false,
      // A transaction scope is only opened at the top level; scoped adapters never nest.
      transaction:
        transactionID === undefined
          ? async (callback) => {
              const id = await dbAdapter.beginTransaction()
              if (id === null || id === undefined) {
                throw new Error(
                  'payload-access-suite: Better Auth transactions require Payload transaction support; do not set postgresAdapter transactionOptions to false'
                )
              }
              try {
                const result = await callback(
                  buildAdapter({ payload, usersSlug, transactionID: id }, options) as never
                )
                await dbAdapter.commitTransaction(id)
                return result
              } catch (error) {
                await dbAdapter.rollbackTransaction(id)
                throw error
              }
            }
          : false,
    },
    adapter: () => custom,
  })

  return factory(options as never) as DBAdapter
}

/** Better Auth `database` option backed by Payload's Local API (plus Drizzle for atomic claims). */
export function createPayloadAuthAdapter(
  args: AdapterArgs
): NonNullable<BetterAuthOptions['database']> {
  const database = (options: unknown) => buildAdapter(args, options)
  return database as never
}
