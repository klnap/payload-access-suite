/** Preview entry for `email:dev` only — implementation: modules/auth/methods/email-and-password/emails/set-password-email.tsx */

import { SetPasswordEmail as SetPasswordEmailComponent } from '../../../modules/auth/methods/email-and-password/emails/set-password-email'
import type { EmailRenderProps } from '../../../shared/email/types'
import { previewSetPasswordProps } from '../preview-mocks'

const SetPasswordEmail = SetPasswordEmailComponent as typeof SetPasswordEmailComponent & {
  PreviewProps: EmailRenderProps<'set-password'>
}
SetPasswordEmail.PreviewProps = previewSetPasswordProps

// biome-ignore lint/style/noDefaultExport: React Email discovers preview entrypoints by default export.
export default SetPasswordEmail
export { SetPasswordEmail }
