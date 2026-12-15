'use client'

import {
  Button,
  Form,
  RenderFields,
  toast,
  useAuth,
  useConfig,
  useForm,
  useServerFunctions,
  useTranslation,
} from '@payloadcms/ui'
import { abortAndIgnore, handleAbortRef } from '@payloadcms/ui/shared'
import type { ClientField, Data, FormState } from 'payload'
import { type MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { useDocumentValidation } from '../../../../shared/ui/use-document-validation'

/** What the drawer asks of the native form: the validated values, or `null` after validation fails. */
export type InviteProfileHandle = { collect: () => Promise<Data | null> }

type AnyField = ClientField & {
  name?: string
  tabs?: Array<{ name?: string; fields: ClientField[] }>
}

/** Names a field list stores at its top level, looking through layout-only containers. */
function storedNames(fields: readonly AnyField[]): string[] {
  return fields.flatMap((field) => {
    if (typeof field.name === 'string') return [field.name]
    const nested = (field as { fields?: AnyField[] }).fields
    if (nested) return storedNames(nested)
    return (field.tabs ?? []).flatMap((tab) =>
      tab.name ? [tab.name] : storedNames(tab.fields as AnyField[])
    )
  })
}

/**
 * The host's own fields from the users collection's client config, in document order and wherever the host
 * placed them (Account tab, sidebar, rows, collapsibles, tabs). `names` comes from the server: the stored
 * fields that are neither Access Suite's nor Payload's. A named tab is offered as a tabs field of its own.
 */
function applicationFields(fields: readonly AnyField[], names: ReadonlySet<string>): ClientField[] {
  return fields.flatMap((field): ClientField[] => {
    if (typeof field.name === 'string') return names.has(field.name) ? [field] : []
    const nested = (field as { fields?: AnyField[] }).fields
    if (nested) {
      const inner = applicationFields(nested, names)
      return inner.length > 0 ? [{ ...field, fields: inner } as ClientField] : []
    }
    return (field.tabs ?? []).flatMap((tab): ClientField[] => {
      if (tab.name) return names.has(tab.name) ? [{ ...field, tabs: [tab] } as ClientField] : []
      return applicationFields(tab.fields as AnyField[], names)
    })
  })
}

type FieldPermission = true | { create?: unknown; fields?: Record<string, FieldPermission> }

/** Whether the administrator may supply a value for the field: Payload's own `create` permission. */
function mayCreate(permission: FieldPermission | undefined): boolean {
  return permission === true || Boolean(permission?.create)
}

/**
 * Fields the administrator may create. Payload would show the others read-only; an invitation only
 * collects values, so they are left out instead (the server refuses them regardless).
 */
function creatable(
  fields: readonly AnyField[],
  permissions: Record<string, FieldPermission> | undefined
): ClientField[] {
  return fields.flatMap((field): ClientField[] => {
    if (typeof field.name !== 'string') {
      const nested = (field as { fields?: AnyField[] }).fields
      if (nested) return [{ ...field, fields: creatable(nested, permissions) } as ClientField]
      if (field.tabs) {
        const tabs = field.tabs.flatMap((tab) => {
          const inner = tab.name
            ? creatable(
                [{ name: tab.name, type: 'group', fields: tab.fields } as unknown as AnyField],
                permissions
              )[0]
            : undefined
          if (!tab.name)
            return [{ ...tab, fields: creatable(tab.fields as AnyField[], permissions) }]
          return inner ? [{ ...tab, fields: (inner as { fields: ClientField[] }).fields }] : []
        })
        return tabs.length > 0 ? [{ ...field, tabs } as ClientField] : []
      }
      return [field]
    }
    const permission = permissions?.[field.name]
    if (!mayCreate(permission)) return []
    const nested = (field as { fields?: AnyField[] }).fields
    if (field.type === 'group' && nested) {
      const inner = typeof permission === 'object' ? permission.fields : undefined
      return [{ ...field, fields: creatable(nested, inner ?? permissions) } as ClientField]
    }
    return [field]
  })
}

function Bridge({
  handleRef,
  onValues,
}: {
  handleRef: MutableRefObject<InviteProfileHandle | null>
  onValues: MutableRefObject<((data: Data) => void) | null>
}) {
  // Read from the context object at call time: Payload replaces its `submit` on every render.
  useDocumentValidation()
  const form = useForm()
  useEffect(() => {
    handleRef.current = {
      collect: async () => {
        let values: Data | null = null
        onValues.current = (data) => {
          values = data
        }
        // Native validation runs first; `onSubmit` only fires when valid.
        try {
          await form.submit({})
          return values
        } finally {
          onValues.current = null
        }
      },
    }
    return () => {
      handleRef.current = null
    }
  }, [form, handleRef, onValues])
  return null
}

/**
 * The host's application-owned user fields inside the invitation drawer, rendered and validated by
 * Payload's own form: the same field components, required rules, defaults, conditions and access as the
 * Users document. Renders nothing when the host has no such fields.
 */
export function InviteProfileFields({
  handleRef,
  names: profileNames,
  onReady,
}: {
  handleRef: MutableRefObject<InviteProfileHandle | null>
  names: readonly string[]
  onReady: (ready: boolean) => void
}) {
  const { t } = useAccessSuiteTranslation()
  const { i18n } = useTranslation()
  const [failed, setFailed] = useState(false)
  const { config, getEntityConfig } = useConfig()
  const { permissions } = useAuth()
  const { getFormState } = useServerFunctions()
  const usersSlug = config.admin.user
  const docPermissions = permissions?.collections?.[usersSlug]
  const fields = useMemo(
    () =>
      creatable(
        applicationFields(
          (getEntityConfig({ collectionSlug: usersSlug })?.fields ?? []) as AnyField[],
          new Set(profileNames)
        ),
        docPermissions?.fields as Record<string, FieldPermission> | undefined
      ),
    [docPermissions, getEntityConfig, profileNames, usersSlug]
  )
  const names = useMemo(() => new Set(storedNames(fields as AnyField[])), [fields])
  const [initialState, setInitialState] = useState<FormState | null>(null)
  const onValues = useRef<((data: Data) => void) | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  // The managed fields (email, names, roles) are collected by the drawer itself, so only the host's own
  // fields are part of this form's state and validation.
  const own = useCallback(
    (state: FormState): FormState =>
      Object.fromEntries(
        Object.entries(state).filter(([path]) => names.has(path.split('.')[0] ?? ''))
      ),
    [names]
  )

  const build = useCallback(
    async (formState: FormState | undefined, submitted: boolean) => {
      const controller = handleAbortRef(abortRef as MutableRefObject<AbortController>)
      const response = await getFormState({
        collectionSlug: usersSlug,
        // Only the first build starts from empty data; afterwards the form's own values are the source.
        data: formState ? undefined : {},
        docPermissions,
        docPreferences: { fields: {} },
        formState,
        operation: 'create',
        renderAllFields: formState === undefined,
        schemaPath: usersSlug,
        signal: controller.signal,
        skipValidation: !submitted,
      })
      abortRef.current = null
      return response?.state ? own(response.state) : undefined
    },
    [docPermissions, getFormState, own, usersSlug]
  )

  useEffect(() => {
    onReady(fields.length === 0 || initialState !== null)
    if (fields.length === 0 || initialState || failed) return
    let live = true
    const fail = () => {
      if (!live) return
      toast.error(t('accessSuite:rbac:inviteProfileLoadFailed'))
      setFailed(true)
    }
    void build(undefined, false)
      .then((state) => {
        if (!live) return
        if (state) setInitialState(state)
        else fail()
      })
      .catch(fail)
    return () => {
      live = false
      if (abortRef.current) abortAndIgnore(abortRef.current)
    }
  }, [build, fields.length, initialState, failed, onReady, t])

  if (failed)
    return (
      <Button buttonStyle='secondary' type='button' onClick={() => setFailed(false)}>
        {t('accessSuite:rbac:inviteProfileRetry')}
      </Button>
    )

  if (fields.length === 0 || !initialState) return null
  return (
    <Form
      className='access-invite-profile-fields'
      initialState={initialState}
      onChange={[
        async ({ formState, submitted }) =>
          (await build(formState, Boolean(submitted))) ?? formState,
      ]}
      // Payload returns early on invalid beforeSubmit state, before its normal error toast.
      beforeSubmit={[
        async ({ formState }) => {
          const state = (await build(formState, true)) ?? formState
          if (Object.values(state).some((field) => field.valid === false)) {
            toast.error(i18n.t('error:correctInvalidFields'))
          }
          return state
        },
      ]}
      onSubmit={(_fields, data) => onValues.current?.(data)}
    >
      <Bridge handleRef={handleRef} onValues={onValues} />
      <RenderFields
        fields={fields}
        parentIndexPath=''
        parentPath=''
        parentSchemaPath={usersSlug}
        permissions={(docPermissions?.fields ?? {}) as never}
      />
    </Form>
  )
}
