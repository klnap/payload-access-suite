import { postPasswordEmailRequest } from '../../../../shared/http/password-email-request'
import { API_PATH } from '../../../../shared/paths/api-paths'

export const sendUserPasswordReset = (args: { userId: string }) =>
  postPasswordEmailRequest(API_PATH.users.sendPasswordReset, { userId: args.userId })
