import { type BetterAuthDBSchema, type DBFieldAttribute, getAuthTables } from '@better-auth/core/db'
import type { BetterAuthOptions } from 'better-auth'
import { bearer, twoFactor } from 'better-auth/plugins'
import type { CollectionConfig, Field } from 'payload'
import { PAS_PREFIX } from '../../../core/identity/namespace'
import {
  ACCOUNT_ADDITIONAL_FIELDS,
  SESSION_ADDITIONAL_FIELDS,
  VERIFICATION_ADDITIONAL_FIELDS,
} from './schema-fields'

/** Better Auth models that are not Auth Store collections: users live in the `users` collection. */
const MODELS_STORED_ELSEWHERE = new Set(['user'])
/** Replaced by `pas-rate-limits`, which backs Better Auth through `rateLimit.customStorage`. */
const MODELS_REPLACED = new Set(['rateLimit'])

export const RATE_LIMIT_SLUG = `${PAS_PREFIX}-rate-limits` as const

const kebab = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()

/** Payload slug of the collection that stores a Better Auth model. */
export function authStoreSlug(model: string): string {
  const base = kebab(model)
  return `${PAS_PREFIX}-${base.endsWith('s') ? base : `${base}s`}`
}

const deny = () => false

/** True for collections created by `createAuthStoreCollections`. */
export function isAuthStoreCollection(collection: { custom?: unknown }): boolean {
  return (
    typeof collection.custom === 'object' &&
    collection.custom !== null &&
    (collection.custom as { accessSuiteAuthStore?: unknown }).accessSuiteAuthStore === true
  )
}

function toPayloadField(name: string, def: DBFieldAttribute): Field {
  const unique = Boolean(def.unique)
  const required = def.required !== false
  const indexed = unique || Boolean(def.references)
  const type = def.type

  if (type === 'string') {
    return { name, type: 'text', required, unique, index: indexed }
  }
  if (type === 'number') {
    return { name, type: 'number', required, unique, index: indexed }
  }
  if (type === 'boolean') {
    return {
      name,
      type: 'checkbox',
      defaultValue: typeof def.defaultValue === 'boolean' ? def.defaultValue : false,
    }
  }
  if (type === 'date') {
    return { name, type: 'date', required, index: indexed }
  }
  if (type === 'json' || type === 'string[]' || type === 'number[]') {
    return { name, type: 'json', required }
  }
  throw new Error(
    `payload-access-suite: Better Auth field "${name}" has type ${JSON.stringify(type)}, which has no Auth Store mapping`
  )
}

function closedCollection(slug: string, model: string, fields: Field[]): CollectionConfig {
  return {
    slug,
    // Better Auth owns createdAt/updatedAt as ordinary fields of each model.
    timestamps: false,
    versions: false,
    trash: false,
    graphQL: false,
    // Credentials and session tokens live here: no REST routes, no Admin entry, no access for anyone.
    endpoints: false,
    admin: { hidden: true },
    access: {
      create: deny,
      read: deny,
      update: deny,
      delete: deny,
      unlock: deny,
      readVersions: deny,
    },
    custom: { accessSuiteAuthStore: true, authModel: model },
    fields,
  }
}

/** Better Auth schema options that decide which tables exist. Mirrors `composeBetterAuthOptions`. */
export function buildAuthStoreSchemaOptions(args: { loginOtp: boolean }): BetterAuthOptions {
  return {
    verification: { additionalFields: VERIFICATION_ADDITIONAL_FIELDS },
    account: { additionalFields: ACCOUNT_ADDITIONAL_FIELDS },
    session: { additionalFields: SESSION_ADDITIONAL_FIELDS },
    plugins: [bearer(), ...(args.loginOtp ? [twoFactor({ totpOptions: { disable: true } })] : [])],
  }
}

export function createAuthStoreCollections(schema: BetterAuthDBSchema): CollectionConfig[] {
  const collections: CollectionConfig[] = []
  for (const [model, table] of Object.entries(schema)) {
    if (MODELS_STORED_ELSEWHERE.has(model) || MODELS_REPLACED.has(model)) continue
    const fields = Object.entries(table.fields).map(([name, def]) => toPayloadField(name, def))
    collections.push(closedCollection(authStoreSlug(model), model, fields))
  }
  collections.push(
    closedCollection(RATE_LIMIT_SLUG, 'accessSuiteRateLimit', [
      { name: 'key', type: 'text', required: true, unique: true, index: true },
      { name: 'count', type: 'number', required: true },
      { name: 'lastRequest', type: 'number', required: true },
    ])
  )
  return collections
}

export function createAuthStoreCollectionsFromOptions(args: {
  loginOtp: boolean
}): CollectionConfig[] {
  // `better-auth` and `@better-auth/core` each resolve their own copy of the option types.
  const options = buildAuthStoreSchemaOptions(args) as unknown as Parameters<
    typeof getAuthTables
  >[0]
  return createAuthStoreCollections(getAuthTables(options))
}
