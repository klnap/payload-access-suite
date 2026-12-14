import { type Field, type FieldHook, ValidationError } from 'payload'
import {
  normalizePersonName,
  PERSON_NAME_MAX_LENGTH,
  PERSON_NAME_REQUIREMENT,
  personDisplayName,
} from '../../../../core/identity/person-name'
import { i18n } from '../../../../shared/i18n/i18n-label'
import { roleLabelsAfterRead } from '../../../rbac/index'
import { hideProvisioningAdmin } from './helpers'

export function prepareUserFields(baseFields: Field[]): Field[] {
  const fields = [...baseFields]
    .filter((f) => {
      if (!('name' in f)) return true
      return f.name !== 'role'
    })
    .map(hideProvisioningAdmin)

  return ensureIdentityFields(fields)
}

const IDENTITY_NAMES = ['firstName', 'lastName'] as const
const IDENTITY_LABEL_KEYS = {
  firstName: 'accessSuite:rbac:fieldFirstName',
  lastName: 'accessSuite:rbac:fieldLastName',
} as const

type IdentityName = (typeof IDENTITY_NAMES)[number]

/** Whitespace is collapsed and the value NFC-normalized before native validation, so blank input fails `required`. */
const normalizeIdentityValue =
  (name: IdentityName): FieldHook =>
  ({ value }) => {
    if (typeof value !== 'string') return value
    const normalized = normalizePersonName(value)
    if (normalized) return normalized
    if (value.trim() === '') return ''
    throw new ValidationError({
      errors: [{ message: `${name} must be ${PERSON_NAME_REQUIREMENT}`, path: name }],
    })
  }

function assertCompatibleIdentityField(field: Field, name: IdentityName): void {
  const f = field as Record<string, unknown>
  const problem =
    f.type !== 'text'
      ? 'must be a text field'
      : f.hasMany
        ? 'must not be hasMany'
        : f.virtual
          ? 'must not be virtual'
          : f.localized
            ? 'must not be localized'
            : f.required === false
              ? 'must be required'
              : undefined
  if (problem) {
    throw new Error(
      `payload-access-suite: users field "${name}" is managed by Access Suite and ${problem}. ` +
        'Remove the field to use the default, or keep it a required, plain, non-localized text field.'
    )
  }
}

/**
 * `firstName` and `lastName` are required native text fields. A host definition is kept (label, admin,
 * access, hooks, validate, defaultValue) when it is compatible; an incompatible one is a configuration error.
 */
function ensureIdentityFields(fields: Field[]): Field[] {
  const prepared = fields.map((f) => {
    const name = IDENTITY_NAMES.find((n) => 'name' in f && f.name === n)
    if (!name) return f
    assertCompatibleIdentityField(f, name)
    const hooks = (f as { hooks?: { beforeValidate?: FieldHook[] } }).hooks
    return {
      ...f,
      required: true,
      maxLength: PERSON_NAME_MAX_LENGTH,
      label: (f as { label?: unknown }).label ?? i18n(IDENTITY_LABEL_KEYS[name]),
      hooks: {
        ...hooks,
        beforeValidate: [normalizeIdentityValue(name), ...(hooks?.beforeValidate ?? [])],
      },
    } as Field
  })
  const missing = IDENTITY_NAMES.filter((n) => !prepared.some((f) => 'name' in f && f.name === n))
  return [
    ...missing.map(
      (name) =>
        ({
          name,
          type: 'text',
          required: true,
          maxLength: PERSON_NAME_MAX_LENGTH,
          label: i18n(IDENTITY_LABEL_KEYS[name]),
          hooks: { beforeValidate: [normalizeIdentityValue(name)] },
        }) as Field
    ),
    ...prepared,
  ]
}

const configureActiveField = (f: Field) => {
  if (!('name' in f) || f.name !== 'isActive') return f
  const prevAdmin = 'admin' in f && f.admin && typeof f.admin === 'object' ? { ...f.admin } : {}
  return {
    ...f,
    type: 'checkbox' as const,
    label: 'label' in f && f.label != null ? f.label : i18n('accessSuite:rbac:fieldStatus'),
    admin: {
      ...prevAdmin,
      position: 'sidebar',
    },
  }
}

export function ensureActiveField(fields: Field[]): Field[] {
  const hasActive = fields.some((f) => 'name' in f && f.name === 'isActive')
  if (!hasActive) {
    fields.push(
      configureActiveField({
        name: 'isActive',
        type: 'checkbox',
        defaultValue: false,
        label: i18n('accessSuite:rbac:fieldStatus'),
      }) as Field
    )
    return fields
  }
  return fields.map(configureActiveField) as Field[]
}

// Protected and ordinary roles share the native relationship field.
const configureRolesField = (f: Field) => {
  if (!('name' in f) || f.name !== 'roles') return f
  const prevAdmin = 'admin' in f && f.admin && typeof f.admin === 'object' ? { ...f.admin } : {}
  delete (prevAdmin as { description?: unknown }).description
  const next = {
    ...f,
    label: i18n('accessSuite:rbac:fieldRole'),
    type: 'relationship' as const,
    relationTo: 'roles' as never,
    hasMany: true,
    required: false,
    index: true,
    admin: {
      ...prevAdmin,
      position: 'sidebar',
      disableListColumn: true,
      description: i18n('accessSuite:rbac:systemRoleAssignmentHelp'),
      components: {
        ...((prevAdmin as { components?: object }).components ?? {}),
        Cell: '@klnap/payload-access-suite/rsc#RolesListCell',
      },
    },
  }
  Reflect.deleteProperty(next, 'filterOptions')
  return next
}

export function ensureRolesField(fields: Field[]): Field[] {
  const hasRolesField = fields.some((f) => 'name' in f && f.name === 'roles')
  const configured = fields.map(configureRolesField) as Field[]
  if (!hasRolesField) {
    configured.push(
      configureRolesField({
        name: 'roles',
        type: 'relationship',
        relationTo: 'roles' as never,
        hasMany: true,
        required: true,
        index: true,
      }) as Field
    )
  }
  return configured
}

export function ensureRoleLabelsField(fields: Field[]): Field[] {
  const hasRoleLabels = fields.some((f) => 'name' in f && f.name === 'roleLabels')
  if (!hasRoleLabels) {
    fields.push({
      name: 'roleLabels',
      type: 'text',
      label: i18n('accessSuite:rbac:fieldRole'),
      virtual: true,
      admin: {
        readOnly: true,
        hidden: true,
        disableListFilter: true,
      },
      hooks: {
        afterRead: [roleLabelsAfterRead],
      },
    })
  }
  return fields
}

export function ensureAvatarField(fields: Field[]): Field[] {
  const hasAvatar = fields.some((f) => 'name' in f && f.name === 'avatar')
  if (!hasAvatar) {
    fields.unshift({
      name: 'avatar',
      type: 'text',
      label: i18n('accessSuite:rbac:fieldAvatar'),
      virtual: true,
      admin: {
        readOnly: true,
        hidden: true,
        disableListFilter: true,
        components: {
          Cell: '@klnap/payload-access-suite/rsc#UserAvatarCell',
        },
      },
      hooks: {
        afterRead: [
          ({ data }) => {
            const email = typeof data?.email === 'string' ? data.email : ''
            return personDisplayName(data) || email.trim() || ''
          },
        ],
      },
    })
  }
  return fields
}

// Email = login identity (shared with BA). Never stock-editable after create.
// Document UI: identity inside Account tab (UserIdentityField). List keeps columns.
const lockEmailField = (f: Field) => {
  if (!('name' in f) || f.name !== 'email') return f
  return {
    ...f,
    admin: {
      ...('admin' in f && f.admin && typeof f.admin === 'object' ? f.admin : undefined),
      readOnly: true,
      hidden: true,
    },
    access: {
      ...('access' in f && f.access && typeof f.access === 'object' ? f.access : undefined),
      update: () => false,
    },
  }
}

export function ensureEmailField(fields: Field[]): Field[] {
  const locked = fields.map(lockEmailField) as Field[]
  const hasEmail = locked.some((f) => 'name' in f && f.name === 'email')
  if (!hasEmail) {
    locked.unshift(
      lockEmailField({
        name: 'email',
        type: 'email',
        required: true,
        unique: true,
      }) as Field
    )
  }
  return locked
}

/** The identity UI field edits both names; the stock inputs stay out of the document so nothing renders twice. */
export function hideIdentityFields(fields: Field[]): Field[] {
  return fields.map((f) => {
    if (!('name' in f) || !IDENTITY_NAMES.some((n) => n === f.name)) return f
    return {
      ...f,
      admin: {
        ...('admin' in f && f.admin && typeof f.admin === 'object' ? f.admin : undefined),
        hidden: true,
      },
    }
  }) as Field[]
}
