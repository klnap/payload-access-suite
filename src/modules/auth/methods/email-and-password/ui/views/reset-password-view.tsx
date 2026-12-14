import type { AdminViewServerProps } from 'payload'
import { PasswordTokenView } from './password-token-view'

/** Better Auth reset flow (`/reset-password?token=`) with theme chrome. */
export async function ResetPasswordView(props: AdminViewServerProps) {
  return <PasswordTokenView {...props} flow='reset' />
}
