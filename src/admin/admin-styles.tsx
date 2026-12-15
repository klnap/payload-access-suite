'use client'

import type { ReactNode } from 'react'
import { useAuthRedirectToast } from '../shared/ui/auth-redirect'
import './styles/admin.css'
import '../modules/rbac/ui/styles/permissions-matrix.css'
import '../modules/sessions/ui/styles/sessions.css'

/** Load Access Suite styles at the native Admin layout boundary. */
export function AdminStyles(props: { children?: ReactNode }): ReactNode
export function AdminStyles(): null
export function AdminStyles(props?: { children?: ReactNode }): ReactNode {
  useAuthRedirectToast()
  return props?.children ?? null
}
