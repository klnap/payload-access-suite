import type { Payload, Plugin } from 'payload'
import { validateFooterItems } from '../../admin/footer-items'
import type { BetterAuthInstance } from '../../better-auth/auth-users'
import { createAuthUsersFacade } from '../../better-auth/auth-users'
import {
  composeBetterAuthOptions,
  createPrivateAuth,
} from '../../better-auth/config/compose-auth-options'
import { normalizePersonName, PERSON_NAME_REQUIREMENT } from '../../core/identity/person-name'
import type { PermissionCatalog } from '../../core/rbac/permission-catalog'
import { createChangePassword } from '../../modules/auth/methods/email-and-password/services/change-password'
import { createCompleteSetPassword } from '../../modules/auth/methods/email-and-password/services/complete-set-password'
import { createRequestPasswordEmail } from '../../modules/auth/methods/email-and-password/services/request-password-email'
import { createSendPasswordReset } from '../../modules/auth/methods/email-and-password/services/send-password-reset'
import { createSendSetPassword } from '../../modules/auth/methods/email-and-password/services/send-set-password'
import { createSetPassword } from '../../modules/auth/methods/email-and-password/services/set-password'
import { jsonWithInviteFlowHeaders } from '../../modules/invitations/http/invite-flow-response-headers'
import { createAcceptInvite } from '../../modules/invitations/services/accept/invite-accept'
import { expireStaleInvitations } from '../../modules/invitations/services/expiry/expire-stale-invitations'
import {
  createExpireInvitation,
  createRevokeInvitation,
} from '../../modules/invitations/services/expiry/invitation-expire-revoke'
import { hasNonTerminalInvitation } from '../../modules/invitations/services/has-nonterminal-invitation'
import { abandonInviteProvisioningUser } from '../../modules/invitations/services/provisioning/abandon-provisioning-user'
import { issueInviteReset as issueInviteResetImpl } from '../../modules/invitations/services/provisioning/issue-invite-reset'
import { supersedePendingInvitationsForUser } from '../../modules/invitations/services/supersede-user-invitations'
import {
  canAccessAdmin,
  createPermissionEvaluator,
  effectiveIsSuperAdmin,
} from '../../modules/rbac'
import { createSessionsService } from '../../modules/sessions/services/create-sessions-service'
import { applicationUserData, assertUserCreatable } from '../../modules/users/index'
import { createCreateSharedUser } from '../../modules/users/services/create-shared-user'
import { createDeleteSharedUser } from '../../modules/users/services/delete-shared-user'
import { loadUserAuthAccountInsights } from '../../modules/users/services/user-document-enrichment'
import { nativeRecordId } from '../../payload/collections/record-id'
import { resolveUsersSlugFromPayload } from '../../payload/collections/resolve-users-slug'
import { getRegisteredAuth, registerRuntime } from '../../payload/context/access-suite-surface'
import { setRegisteredHost } from '../../payload/context/host-registry'
import { runWithInternalOperation } from '../../payload/context/operation-als'
import { normalizeEmail } from '../../shared/email/rendering/email'
import {
  assertNoUpstreamKeyring,
  deriveSecret,
  resolveAuthMethods,
} from '../config/resolve-auth-config'
import { resolveRbacRegisterConfig } from '../config/resolve-permission-models'
import type { AccessSuiteConfig } from '../config/types'
import { validateConfig, validateHostRuntime } from '../config/validate-config'
import { createPayloadPlugin } from '../payload-plugin'
import type { AccessSuiteApi } from './access-suite-api'
import { buildHostFromPayload } from './build-host'
import { assertRuntimeSelfCheck } from './runtime-self-check'
import type { HostRuntimeDeps } from './types'

/** Build sealed runtime from internal host deps. */
function createAccessSuiteRuntime(
  payload: Payload,
  host: HostRuntimeDeps,
  catalog: PermissionCatalog
) {
  validateHostRuntime(host)

  let acceptInvite: ReturnType<typeof createAcceptInvite> = async () => {
    throw new Error('payload-access-suite: auth not ready')
  }
  let completeSetPassword: (args: { token: string; password: string }) => Promise<unknown> =
    async () => {
      throw new Error('payload-access-suite: auth not ready')
    }
  let auth: BetterAuthInstance
  const options = composeBetterAuthOptions({
    host,
    acceptInvite: (body) => acceptInvite({ ...body, invitationId: String(body.invitationId) }),
    jsonWithInviteFlowHeaders,
    completeSetPassword: (body) => completeSetPassword(body),
    getAuthContext: () => auth,
    getAuthHandler: () => auth.handler.bind(auth),
  })

  auth = createPrivateAuth(options)
  const facade = createAuthUsersFacade(auth)
  const authSecret = host.betterAuthOptions.secret
  if (!authSecret) {
    throw new Error('payload-access-suite: betterAuth secret required')
  }
  const sessionsService = createSessionsService(auth)

  acceptInvite = createAcceptInvite(host, facade, auth)
  const setPassword = createSetPassword(host, facade, async (userId) =>
    hasNonTerminalInvitation(await host.getPayload(), userId)
  )
  completeSetPassword = createCompleteSetPassword(host, facade, auth, setPassword)
  const sendPasswordReset = createSendPasswordReset(host, facade, auth)
  const sendSetPassword = createSendSetPassword(host, facade, auth)
  host.nativePasswordEmail = { reset: sendPasswordReset, set: sendSetPassword }
  const usersSlug = resolveUsersSlugFromPayload(payload)
  const userKey = (id: string | number) => String(nativeRecordId(payload, usersSlug, id))
  const invitationKey = (id: string | number) => String(nativeRecordId(payload, 'invitations', id))
  const deleteUser = createDeleteSharedUser(host, supersedePendingInvitationsForUser)
  const expireInvitation = createExpireInvitation(host)
  const revokeInvitation = createRevokeInvitation(host)
  const changePassword = createChangePassword(host, facade, auth)
  const createUser = createCreateSharedUser(host, facade, {
    issueInviteReset: issueInviteResetImpl,
    abandonInviteProvisioningUser,
  })

  const api: AccessSuiteApi = {
    users: {
      create: async (args) => {
        const result = await createUser(args)
        return 'invitationId' in result && result.invitationId !== undefined
          ? {
              ...result,
              invitationId: nativeRecordId(payload, 'invitations', result.invitationId),
            }
          : result
      },
      setRoles: async ({ userId, roleIds }) => {
        const id = userKey(userId)
        const roles = [
          ...new Set(roleIds.map((roleId) => nativeRecordId(payload, 'roles', roleId))),
        ]
        await runWithInternalOperation(
          { kind: 'USER_ROLES_UPDATE', model: 'users', targetId: id, fields: ['roles'] },
          () =>
            payload.update({
              collection: usersSlug,
              id,
              data: { roles },
              overrideAccess: true,
            })
        )
        return { ok: true }
      },
      delete: ({ userId }) => deleteUser({ userId: userKey(userId) }),
      hasPasswordLogin: async ({ userId }) =>
        Boolean(await facade.findCredentialAccount(userKey(userId))),
      getAuthAccountInsights: async ({ userId }) => {
        const payload = await host.getPayload()
        return loadUserAuthAccountInsights({ payload, userId: userKey(userId) })
      },
    },
    sessions: {
      list: async ({ targetUserId, headers }) => {
        const currentSessionToken = await sessionsService.resolveCurrentSessionToken(headers)
        return sessionsService.listSessionsForUser({
          targetUserId: userKey(targetUserId),
          currentSessionToken,
        })
      },
      revoke: async ({ targetUserId, sessionId }) => {
        await sessionsService.revokeSessionForUser({
          targetUserId: userKey(targetUserId),
          sessionId,
        })
        return { ok: true }
      },
      revokeAll: async ({ targetUserId }) => {
        await sessionsService.revokeAllSessionsForUser(userKey(targetUserId))
        return { ok: true }
      },
    },
    invitations: {
      issue: async ({ data, firstName, lastName, ...args }) => {
        const names = {
          firstName: normalizePersonName(firstName) ?? undefined,
          lastName: normalizePersonName(lastName) ?? undefined,
        }
        const roleIds = args.roleIds.map((id) => String(nativeRecordId(payload, 'roles', id)))
        let userData: Record<string, unknown> = {}
        if (args.reason === 'create') {
          if (!names.firstName || !names.lastName) {
            throw new Error(`firstName and lastName required: each ${PERSON_NAME_REQUIREMENT}`)
          }
          userData = applicationUserData(payload, usersSlug, data)
          await assertUserCreatable(host, payload, usersSlug, {
            email: normalizeEmail(args.email),
            firstName: names.firstName,
            lastName: names.lastName,
            roleIds,
            data: userData,
          })
        }
        const result = await issueInviteResetImpl(host, facade, {
          ...args,
          ...names,
          userData,
          roleIds,
          userId: args.userId === undefined ? undefined : userKey(args.userId),
          invitationId:
            args.invitationId === undefined ? undefined : invitationKey(args.invitationId),
        })
        return {
          ...result,
          invitationId: nativeRecordId(payload, 'invitations', result.invitationId),
        }
      },
      expire: ({ invitationId }) => expireInvitation({ invitationId: invitationKey(invitationId) }),
      expireStale: (options) =>
        expireStaleInvitations({
          payload,
          expire: ({ invitationId }) =>
            expireInvitation({ invitationId: invitationKey(invitationId) }),
          ...options,
        }),
      revoke: ({ invitationId }) => revokeInvitation({ invitationId: invitationKey(invitationId) }),
      accept: async (args) => {
        const result = await acceptInvite({
          ...args,
          invitationId: invitationKey(args.invitationId),
        })
        return 'status' in result
          ? { ...result, userId: nativeRecordId(payload, usersSlug, result.userId) }
          : result
      },
    },
    permissions: Object.freeze({
      isSuperAdmin: effectiveIsSuperAdmin,
      canAccessAdmin,
      can: createPermissionEvaluator(catalog),
    }),
    passwords: {
      set: (args) => setPassword({ ...args, userId: userKey(args.userId) }),
      change: (args) => changePassword({ ...args, userId: userKey(args.userId) }),
      sendReset: ({ userId, redirectTo }) =>
        sendPasswordReset({ userId: userKey(userId), redirectTo }),
      sendSet: ({ userId, redirectTo }) => sendSetPassword({ userId: userKey(userId), redirectTo }),
      requestEmail: createRequestPasswordEmail(host, facade, auth, {
        sendPasswordReset,
        sendSetPassword,
      }),
    },
  }

  const handler = (request: Request) => auth.handler(request)
  setRegisteredHost(payload, host)

  return { handler, api, auth }
}

/**
 * Payload Access Suite plugin — `plugins: [accessSuite()]`.
 *
 * Server URL, DB, trusted origins come from Payload config.
 * After initialization, use `getAccessSuite(payload)` for the trusted server API.
 */
export function accessSuite(options: AccessSuiteConfig = {}): Plugin {
  validateConfig(options)
  const footerItems = options.admin?.footer?.items ?? []
  validateFooterItems(footerItems)

  const authMethods = resolveAuthMethods(options)
  const loginFlags = {
    emailAndPassword: authMethods.emailAndPassword,
    loginOtp: authMethods.loginOtp,
  }

  const getAuth = (payload: Payload) => getRegisteredAuth(payload)
  const explicitSecret = options.secret

  return (config) => {
    const secret = explicitSecret ?? deriveSecret(config.secret)
    return createPayloadPlugin({
      apiTokenSecret: secret,
      loginFlags,
      resolveRegister: (config) => resolveRbacRegisterConfig(options, config),
      categories: options.permissions?.matrix?.categories,
      resources: options.permissions?.matrix?.resources,
      invitations: options.invitations !== false,
      apiTokens: options.apiTokens !== false,
      footerItems,
      sourceAddress: options.rateLimit?.sourceAddress,
      adminAccessHub: options.admin?.accessHub !== false,
      getAuth,
      onReady: async (payload, usersSlug, catalog) => {
        assertNoUpstreamKeyring(process.env)
        const host = buildHostFromPayload(payload, { ...options, secret })
        setRegisteredHost(payload, host)
        await assertRuntimeSelfCheck({
          payload,
          usersSlug,
          publishTargets: [],
        })
        const runtime = createAccessSuiteRuntime(payload, host, catalog)
        await runtime.auth.$context
        registerRuntime(payload, runtime)
      },
    })(config)
  }
}
