import type { AuthUsersFacade } from '../../../../../better-auth/auth-users'
import {
  isStrongPassword,
  passwordPolicyMessage,
} from '../../../../../core/identity/password-policy'
import { resolveUsersSlugFromPayload } from '../../../../../payload/collections/resolve-users-slug'
import { runWithInternalOperation } from '../../../../../payload/context/operation-als'
import { hostPayload } from '../../../../../payload/context/payload-host'
import type { HostRuntimeDeps } from '../../../../../plugin/runtime/types'

export function createChangePassword(
  host: HostRuntimeDeps,
  facade: AuthUsersFacade,
  auth: {
    api: {
      changePassword: (args: {
        body: { currentPassword: string; newPassword: string; revokeOtherSessions?: boolean }
        headers: Headers
      }) => Promise<unknown>
    }
  }
) {
  return async function changePassword(args: {
    userId: string
    currentPassword: string
    newPassword: string
    headers: Headers
  }): Promise<{ status: true }> {
    if (!isStrongPassword(args.newPassword)) {
      throw new Error(passwordPolicyMessage())
    }

    const payload = await hostPayload(host)
    const usersSlug = resolveUsersSlugFromPayload(payload)
    const user = await payload.findByID({
      collection: usersSlug,
      id: args.userId,
      depth: 0,
      overrideAccess: true,
    })
    if (!user || user.isActive === false) throw new Error('forbidden')

    const cred = await facade.findCredentialAccount(args.userId)
    if (!cred) throw new Error('no credential')

    return runWithInternalOperation({ kind: 'CHANGE_PASSWORD', userId: args.userId }, async () => {
      // Discard returned token — HTTP /change-password disabled
      await auth.api.changePassword({
        body: {
          currentPassword: args.currentPassword,
          newPassword: args.newPassword,
          revokeOtherSessions: true,
        },
        headers: args.headers,
      })
      return { status: true }
    })
  }
}
