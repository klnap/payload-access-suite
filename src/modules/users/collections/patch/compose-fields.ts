import type { Field } from 'payload'
import { lockListColumns, withOwnedTimestamps } from '../../../../payload/collections/list-columns'
import { applyUserAdminTabsLayout } from '../../fields/user-admin-tabs'
import { guardFieldAfterHooks } from './dry-run'
import { ensureAccountEnrichmentFields } from './field-hooks'
import {
  ensureActiveField,
  ensureAvatarField,
  ensureEmailField,
  ensureRoleLabelsField,
  ensureRolesField,
  hideIdentityFields,
  prepareUserFields,
} from './fields'
import { ensureProvisioningFields, ensureSystemFlagFields } from './fields-system'
import { USERS_LIST_COLUMNS } from './helpers'

/** Fields a host may not define: Access Suite writes them, and no application definition can stand in for them. */
const SYSTEM_FIELD_NAMES = [
  'pasSessionGeneration',
  'provisioningStatus',
  'provisioningOperationId',
  'provisioningRequestHash',
  'emailVerified',
  'twoFactorEnabled',
  'roleLabels',
  'identity',
  'authAccountInsights',
  'adminUserSessions',
] as const

/** Fields at the top level of a field list, looking through layout-only containers. */
export function topLevelFields(fields: readonly Field[]): Field[] {
  return fields.flatMap((f): Field[] => {
    if ('name' in f && typeof f.name === 'string') return [f]
    if (f.type === 'row' || f.type === 'collapsible') return topLevelFields(f.fields)
    if (f.type === 'tabs') {
      // An unnamed tab is layout only; a named tab stores its fields under its name, like a group.
      return f.tabs.flatMap((tab): Field[] =>
        'name' in tab && tab.name
          ? [{ ...tab, name: tab.name, type: 'group', fields: tab.fields } as unknown as Field]
          : topLevelFields(tab.fields)
      )
    }
    return []
  })
}

export function topLevelFieldNames(fields: readonly Field[]): string[] {
  return topLevelFields(fields).map((f) => (f as { name: string }).name)
}

/** Fields Access Suite adds or manages in `users`, derived from the same pipeline that builds them. */
function managedPipeline(host: Field[], usersSlug: string, trash: boolean): Field[] {
  let fields = prepareUserFields(host)
  fields = ensureActiveField(fields)
  fields = ensureRolesField(fields)
  fields = ensureRoleLabelsField(fields)
  fields = ensureAvatarField(fields)
  fields = ensureSystemFlagFields(fields)
  fields = ensureProvisioningFields(fields)
  fields = ensureEmailField(fields)
  fields = hideIdentityFields(fields)
  fields = ensureAccountEnrichmentFields(fields, usersSlug)
  return lockListColumns(withOwnedTimestamps(fields, { trash }), USERS_LIST_COLUMNS)
}

/** Fields Payload itself stores or injects on an auth collection; never application data. */
const PAYLOAD_AUTH_FIELD_NAMES = [
  'id',
  'createdAt',
  'updatedAt',
  'deletedAt',
  '_status',
  'collection',
  'password',
  'salt',
  'hash',
  'loginAttempts',
  'lockUntil',
  'resetPasswordToken',
  'resetPasswordExpiration',
  '_verified',
  '_verificationToken',
  'apiKey',
  'apiKeyIndex',
  'enableAPIKey',
  'sessions',
] as const

const managedNames = new Map<string, ReadonlySet<string>>()

/**
 * Names that are never application data: everything the managed pipeline produces for an empty host,
 * plus the fields Payload itself stores on an auth collection.
 */
export function managedUserFieldNames(usersSlug: string): ReadonlySet<string> {
  let names = managedNames.get(usersSlug)
  if (!names) {
    // The complete composition for an empty host, including the tab layout's own UI fields.
    const composed = (trash: boolean) =>
      topLevelFieldNames(
        applyUserAdminTabsLayout(managedPipeline([], usersSlug, trash), new Set<string>())
      )
    names = new Set([...composed(false), ...composed(true), ...PAYLOAD_AUTH_FIELD_NAMES])
    managedNames.set(usersSlug, names)
  }
  return names
}

/** Host-defined user fields that are stored and application-owned: not managed by Access Suite or Payload. */
export function applicationFieldNames(hostFields: readonly Field[], usersSlug: string): string[] {
  const managed = managedUserFieldNames(usersSlug)
  return topLevelFields(hostFields)
    .filter((f) => f.type !== 'ui' && !(f as { virtual?: unknown }).virtual)
    .map((f) => (f as { name: string }).name)
    .filter((name) => !managed.has(name))
}

function assertNoSystemFieldDefinitions(host: readonly Field[]): void {
  const defined = new Set(topLevelFieldNames(host))
  for (const name of SYSTEM_FIELD_NAMES) {
    if (defined.has(name)) {
      throw new Error(
        `payload-access-suite: users field "${name}" is reserved for Access Suite and must not be configured`
      )
    }
  }
}

/** A named tab stores its fields under its own name, so it may not take the name of a managed field. */
function assertNoManagedNamedTabs(host: readonly Field[], managed: ReadonlySet<string>): void {
  for (const f of host) {
    if (f.type === 'row' || f.type === 'collapsible') assertNoManagedNamedTabs(f.fields, managed)
    if (f.type !== 'tabs') continue
    for (const tab of f.tabs) {
      if ('name' in tab && tab.name) {
        if (managed.has(tab.name)) {
          throw new Error(
            `payload-access-suite: users named tab "${tab.name}" collides with a field managed by Access Suite or Payload; rename the tab`
          )
        }
      } else {
        assertNoManagedNamedTabs(tab.fields, managed)
      }
    }
  }
}

/** One data key per name: a named tab and a field (or two fields) sharing a name would be ambiguous. */
function assertUniqueTopLevelNames(host: readonly Field[]): void {
  const seen = new Set<string>()
  for (const name of topLevelFieldNames(host)) {
    if (seen.has(name)) {
      throw new Error(
        `payload-access-suite: users field or tab "${name}" is defined more than once`
      )
    }
    seen.add(name)
  }
  for (const name of ['firstName', 'lastName']) {
    const direct = host.some((f) => 'name' in f && f.name === name)
    if (!direct && seen.has(name)) {
      throw new Error(
        `payload-access-suite: users field "${name}" is managed by Access Suite and must be defined at the top level of the fields, not inside a tab or row. Remove it to use the default.`
      )
    }
  }
}

export function composeUserFields(host: Field[], usersSlug: string, trash: boolean): Field[] {
  assertNoSystemFieldDefinitions(host)
  const managed = managedUserFieldNames(usersSlug)
  assertNoManagedNamedTabs(host, managed)
  assertUniqueTopLevelNames(host)
  host = guardFieldAfterHooks(host)
  return applyUserAdminTabsLayout(managedPipeline(host, usersSlug, trash), managed)
}
