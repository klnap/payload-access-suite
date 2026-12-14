/** Preview entry for `email:dev` only — implementation: modules/auth/methods/email-and-password/emails/reset-password-email.tsx */

import { ResetPasswordEmail as ResetPasswordEmailComponent } from '../../../modules/auth/methods/email-and-password/emails/reset-password-email'
import type { EmailRenderProps } from '../../../shared/email/types'
import { previewResetPasswordProps } from '../preview-mocks'

const ResetPasswordEmail = ResetPasswordEmailComponent as typeof ResetPasswordEmailComponent & {
  PreviewProps: EmailRenderProps<'reset-password'>
}
ResetPasswordEmail.PreviewProps = previewResetPasswordProps

// biome-ignore lint/style/noDefaultExport: React Email discovers preview entrypoints by default export.
export default ResetPasswordEmail
export { ResetPasswordEmail }
