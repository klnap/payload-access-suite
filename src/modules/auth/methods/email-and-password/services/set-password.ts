import type { AuthUsersFacade } from '../../../../../better-auth/auth-users'
import { assertCredentialAccountExists } from '../../../../../better-auth/security/postconditions'
import { newId } from '../../../../../core/identity/ids'
import {
  isStrongPassword,
  passwordPolicyMessage,
} from '../../../../../core/identity/password-policy'
import { resolveUsersSlugFromPayload } from '../../../../../payload/collections/resolve-users-slug'
import {
  getInternalOperation,
  runWithInternalOperation,
} from '../../../../../payload/context/operation-als'
import { hostPayload } from '../../../../../payload/context/payload-host'
import type { HostRuntimeDeps } from '../../../../../plugin/runtime/types'

export function createSetPassword(
  host: HostRuntimeDeps,
  facade: AuthUsersFacade,
  hasNonTerminalInvitation: (userId: string) => Promise<boolean>
) {
  return async function setPassword(args: {
    userId: string
    password: string
  }): Promise<{ status: true }> {
    if (!isStrongPassword(args.password)) {
      throw new Error(passwordPolicyMessage())
    }

    // The checks and the credential insert are one decision: serialize them with deletion, deactivation and
    // role changes of this user. SuperAdmin bootstrap already holds the SuperAdmin guard and is the only unlocked caller.
    const locked = <T>(run: () => Promise<T>): Promise<T> =>
      getInternalOperation()?.kind === 'BOOTSTRAP'
        ? run()
        : host.withAdvisoryLocks([{ kind: 'USER_LIFECYCLE_GUARD', userId: args.userId }], run)
    return locked(async () => {
      const payload = await hostPayload(host)
      const usersSlug = resolveUsersSlugFromPayload(payload)
      const user = (await payload.findByID({
        collection: usersSlug,
        id: args.userId,
        depth: 0,
        overrideAccess: true,
      })) as { isActive?: boolean; provisioningStatus?: string } | null
      const bootstrapRecovery =
        getInternalOperation()?.kind === 'BOOTSTRAP' &&
        user?.isActive === false &&
        user.provisioningStatus === 'provisioning'
      if (!user || (user.isActive === false && !bootstrapRecovery)) throw new Error('forbidden')

      if (await hasNonTerminalInvitation(args.userId)) {
        throw new Error('non-terminal invitation blocks setPassword')
      }

      const existing = await facade.findCredentialAccount(args.userId)
      if (existing) {
        if (!bootstrapRecovery) throw new Error('credential already exists — use changePassword')
        if (!(await facade.verifyCredentialPassword(args.userId, args.password))) {
          throw new Error(
            'pending SuperAdmin bootstrap has a different password; retry with the original password'
          )
        }
        return { status: true }
      }

      const provisioningOperationId = newId()
      return runWithInternalOperation(
        {
          kind: 'SET_PASSWORD',
          userId: args.userId,
          provisioningOperationId,
        },
        async () => {
          const hash = await facade.hashPassword(args.password)
          const account = await facade.createCredentialAccount({
            userId: args.userId,
            passwordHash: hash,
            provisioningOperationId,
          })
          if (!account) throw new Error('setPassword failed')
          await assertCredentialAccountExists((id) => facade.findCredentialAccount(id), args.userId)
          return { status: true }
        }
      )
    })
  }
}
