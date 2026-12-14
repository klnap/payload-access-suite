export {
  buildInvitationEmailCopy,
  buildLoginOtpEmailCopy,
  buildResetPasswordEmailCopy,
  buildSetPasswordEmailCopy,
} from '../plugin/email/build-email-copy'
export { defaultEmailTheme } from '../shared/email/rendering/resolve-email-render-context'

/** Public config-shaped helper retained for consumers; shared rendering uses only email options. */
export function resolveEmailRenderContext(args: {
  payload: Payload
  options: AccessSuiteConfig
  to: string
  userId?: string
  sendKind: EmailSendKind
  appName: string
}) {
  return resolveEmailRenderContextFromEmailOptions({
    ...args,
    options: args.options.email ?? {},
  })
}
export { payloadAdminEmailThemeLight } from '../shared/email/theme/payload-email-theme-tokens'
export type {
  EmailBrand,
  EmailCopyByKind,
  EmailDataByKind,
  EmailEnrichData,
  EmailKind,
  EmailLocaleOptions,
  EmailLogo,
  EmailOptions,
  EmailRenderContext,
  EmailRenderProps,
  EmailSendKind,
  EmailTemplateRegistry,
  EmailThemeColors,
  EmailThemeFooter,
  EmailThemeProvider,
  EmailThemeResolved,
  InvitationEmailCopy,
  InvitationEmailData,
  LoginOtpEmailCopy,
  LoginOtpEmailData,
  ResetPasswordEmailCopy,
  ResetPasswordEmailData,
  SetPasswordEmailCopy,
  SetPasswordEmailData,
} from '../shared/email/types'

import type { Payload } from 'payload'
import type { AccessSuiteConfig } from '../plugin/config/types'
import { resolveEmailRenderContext as resolveEmailRenderContextFromEmailOptions } from '../shared/email/rendering/resolve-email-render-context'
import type { EmailSendKind } from '../shared/email/types'
