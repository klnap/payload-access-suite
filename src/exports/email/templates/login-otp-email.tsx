/** Preview entry for `email:dev` only — implementation: modules/auth/methods/email-and-password/emails/login-otp-email.tsx */

import { LoginOtpEmail as LoginOtpEmailComponent } from '../../../modules/auth/methods/email-and-password/emails/login-otp-email'
import type { EmailRenderProps } from '../../../shared/email/types'
import { previewLoginOtpProps } from '../preview-mocks'

const LoginOtpEmail = LoginOtpEmailComponent as typeof LoginOtpEmailComponent & {
  PreviewProps: EmailRenderProps<'login-otp'>
}
LoginOtpEmail.PreviewProps = previewLoginOtpProps

// biome-ignore lint/style/noDefaultExport: React Email discovers preview entrypoints by default export.
export default LoginOtpEmail
export { LoginOtpEmail }
