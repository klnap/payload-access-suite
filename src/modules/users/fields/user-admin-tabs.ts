import type { Field } from 'payload'
import { i18n } from '../../../shared/i18n/i18n-label'

const TABS_CLASS = 'access-user-admin-tabs'

export function isUserAdminTabsField(f: Field): boolean {
  return 'type' in f && f.type === 'tabs' && f.admin?.className === TABS_CLASS
}

function isSidebarField(f: Field): boolean {
  if (!('admin' in f) || !f.admin || typeof f.admin !== 'object') return false
  return (f.admin as { position?: string }).position === 'sidebar'
}

export function userIdentityUiField(): Field {
  return {
    name: 'identity',
    type: 'ui',
    admin: {
      disableListColumn: true,
      disableListFilter: true,
      components: {
        Field: '@klnap/payload-access-suite/client#UserIdentityField',
      },
    },
  } as Field
}

function sendPasswordResetUiField(): Field {
  return {
    name: 'sendPasswordReset',
    type: 'ui',
    admin: {
      disableListColumn: true,
      disableListFilter: true,
      components: {
        Field: '@klnap/payload-access-suite/client#SendResetPasswordField',
      },
    },
  } as Field
}

/** Native Payload tabs on users edit — Account / Sessions / Security (in-form, not document views). */
export function buildUserAdminTabsField(accountTabFields: Field[]): Field {
  return {
    type: 'tabs',
    admin: {
      className: TABS_CLASS,
    },
    tabs: [
      {
        label: i18n('accessSuite:rbac:accountNav'),
        fields: accountTabFields,
      },
      {
        label: i18n('accessSuite:rbac:accountTabSessions'),
        fields: [
          {
            name: 'userSessions',
            type: 'ui',
            admin: {
              disableListColumn: true,
              disableListFilter: true,
              components: {
                Field: '@klnap/payload-access-suite/client#UserSessionsField',
              },
            },
          } as Field,
        ],
      },
      {
        label: i18n('accessSuite:rbac:accountTabSecurity'),
        fields: [sendPasswordResetUiField()],
      },
    ],
  } as Field
}

/** Stock tabs in main column; identity inside Account tab only. */
export function mergeUserAdminTabsField(fields: Field[], tabsField: Field): Field[] {
  const withoutTabs = fields.filter((f) => !isUserAdminTabsField(f))
  const withoutRootIdentity = withoutTabs.filter((f) => !('name' in f && f.name === 'identity'))
  const withoutTabUi = withoutRootIdentity.filter(
    (f) => !('name' in f && (f.name === 'sendPasswordReset' || f.name === 'authAccountInsightsUi'))
  )

  const sidebar = withoutTabUi.filter(isSidebarField)
  const main = withoutTabUi.filter((f) => !isSidebarField(f))

  // Tabs first in main column — hidden virtual fields must not sit above tab nav (extra gap).
  return [tabsField, ...main, ...sidebar]
}

/** Application-owned and visible: not managed by Access Suite or Payload, and not placed in the sidebar. */
function isAccountTabField(f: Field, managed: ReadonlySet<string>): boolean {
  if (isSidebarField(f)) return false
  if ('name' in f && typeof f.name === 'string') return !managed.has(f.name)
  return f.type === 'row' || f.type === 'collapsible' || f.type === 'tabs'
}

/**
 * Account / Sessions / Security tabs lead the document. Host fields render natively in the Account tab,
 * after the identity row, so their form state, validation and access stay Payload's.
 */
export function applyUserAdminTabsLayout(fields: Field[], managed: ReadonlySet<string>): Field[] {
  const root: Field[] = []
  const account: Field[] = []

  for (const f of fields) {
    if (isUserAdminTabsField(f)) continue
    if ('name' in f && f.name === 'identity') continue
    if ('name' in f && f.name === 'sendPasswordReset') continue
    if ('name' in f && f.name === 'authAccountInsightsUi') continue
    ;(isAccountTabField(f, managed) ? account : root).push(f)
  }

  return mergeUserAdminTabsField(root, buildUserAdminTabsField([userIdentityUiField(), ...account]))
}
