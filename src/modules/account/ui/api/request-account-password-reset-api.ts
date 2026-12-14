import { postPasswordEmailRequest } from '../../../../shared/http/password-email-request'
import { API_PATH } from '../../../../shared/paths/api-paths'

export const requestAccountPasswordReset = () =>
  postPasswordEmailRequest(API_PATH.account.link.passwordReset, {})
