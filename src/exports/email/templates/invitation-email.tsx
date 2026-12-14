/** Preview entry for `email:dev` only — implementation: modules/invitations/emails/invitation-email.tsx */

import { InvitationEmail as InvitationEmailComponent } from '../../../modules/invitations/emails/invitation-email'
import type { EmailRenderProps } from '../../../shared/email/types'
import { previewInvitationProps } from '../preview-mocks'

const InvitationEmail = InvitationEmailComponent as typeof InvitationEmailComponent & {
  PreviewProps: EmailRenderProps<'invitation'>
}
InvitationEmail.PreviewProps = previewInvitationProps

// biome-ignore lint/style/noDefaultExport: React Email discovers preview entrypoints by default export.
export default InvitationEmail
export { InvitationEmail }
