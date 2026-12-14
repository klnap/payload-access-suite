'use client'

import { createContext, type ReactNode, useContext } from 'react'
import { emptyPermissions, type PermissionsValue } from '../../../../core/permissions/shape'

type PermissionsValueState = {
  perms: PermissionsValue
  patch: (next: PermissionsValue) => void
  disabled: boolean
}

const PermissionsValueContext = createContext<PermissionsValueState | null>(null)

/**
 * Supplies a permissions bag to the matrix components. A role form gets it from Payload's form
 * (see PayloadPermissionsBridge); a key page passes its own state. The matrices never know which.
 */
export function PermissionsValueProvider({
  value,
  onChange,
  disabled = false,
  children,
}: {
  value: PermissionsValue | null | undefined
  onChange: (next: PermissionsValue) => void
  disabled?: boolean
  children: ReactNode
}) {
  const state: PermissionsValueState = {
    perms: value ?? emptyPermissions(),
    patch: onChange,
    disabled,
  }
  return (
    <PermissionsValueContext.Provider value={state}>{children}</PermissionsValueContext.Provider>
  )
}

export function usePermissionsField(): PermissionsValueState {
  const state = useContext(PermissionsValueContext)
  if (!state) throw new Error('usePermissionsField needs a PermissionsValueProvider')
  return state
}
