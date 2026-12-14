import { postJson } from '../../../../shared/http/json-fetch'
import { API_PATH } from '../../../../shared/paths/api-paths'

export async function changeAccountPassword(args: {
  currentPassword: string
  newPassword: string
}): Promise<void> {
  await postJson(API_PATH.account.changePassword, args)
}
