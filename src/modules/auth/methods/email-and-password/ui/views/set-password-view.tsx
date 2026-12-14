import type { AdminViewServerProps } from 'payload'
import { PasswordTokenView } from './password-token-view'

/** First-time password link (`/set-password?token=`) with theme chrome. */
export async function SetPasswordView(props: AdminViewServerProps) {
  return <PasswordTokenView {...props} flow='set' />
}
