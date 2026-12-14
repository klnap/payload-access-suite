import { runWithInternalOperation } from '../../../payload/context/operation-als'
import { presentSessions, type RawAuthSession } from '../domain/present-sessions'
import type { SessionView } from '../domain/session-view'

type AuthLike = {
  api: {
    getSession: (args: { headers: Headers; query?: Record<string, boolean | string> }) => Promise<{
      session: { token?: string; id?: string } | null
      user: { id: string } | null
    } | null>
  }
  $context: Promise<{
    internalAdapter: {
      listSessions: (
        userId: string,
        options?: { onlyActiveSessions?: boolean }
      ) => Promise<RawAuthSession[]>
      deleteSession: (token: string) => Promise<void>
    }
  }>
}

const MAX_REVOKE_PASSES = 5

export function createSessionsService(auth: AuthLike) {
  return {
    async resolveCurrentSessionToken(headers: Headers): Promise<string | null> {
      const result = await auth.api.getSession({
        headers,
        query: { disableRefresh: true, disableCookieCache: true },
      })
      const token = result?.session?.token
      return typeof token === 'string' && token.length > 0 ? token : null
    },

    async listSessionsForUser(args: {
      targetUserId: string
      currentSessionToken: string | null
    }): Promise<SessionView[]> {
      const { targetUserId, currentSessionToken } = args
      return runWithInternalOperation({ kind: 'GENERIC_RESET', userId: targetUserId }, async () => {
        const ctx = await auth.$context
        const rows = await ctx.internalAdapter.listSessions(targetUserId, {
          onlyActiveSessions: true,
        })
        return presentSessions(rows as RawAuthSession[], currentSessionToken)
      })
    },

    async revokeSessionForUser(args: { targetUserId: string; sessionId: string }): Promise<void> {
      const { targetUserId, sessionId } = args
      await runWithInternalOperation({ kind: 'GENERIC_RESET', userId: targetUserId }, async () => {
        const ctx = await auth.$context
        // Resolve the bearer token server-side from the target's own active sessions,
        // so the client never has to hold or send another user's token.
        const rows = (await ctx.internalAdapter.listSessions(targetUserId, {
          onlyActiveSessions: true,
        })) as RawAuthSession[]
        const row = rows.find(
          (r) => String(r.id) === sessionId && String(r.userId) === targetUserId
        )
        if (!row || typeof row.token !== 'string' || row.token.length === 0) {
          throw new Error('Session not found')
        }
        await ctx.internalAdapter.deleteSession(row.token)
      })
    },

    async revokeAllSessionsForUser(targetUserId: string): Promise<void> {
      await runWithInternalOperation({ kind: 'GENERIC_RESET', userId: targetUserId }, async () => {
        const ctx = await auth.$context
        // Listing then deleting is not atomic: a sign-in that commits in between would survive. Repeat
        // until a pass finds nothing, which closes every window except one that opens after the last
        // pass. That sign-in started after this call, so it is a new login, not a surviving old one.
        for (let pass = 0; pass < MAX_REVOKE_PASSES; pass++) {
          const rows = await ctx.internalAdapter.listSessions(targetUserId, {
            onlyActiveSessions: true,
          })
          if (rows.length === 0) return
          for (const row of rows) {
            const token = (row as RawAuthSession).token
            if (typeof token === 'string' && token.length > 0) {
              await ctx.internalAdapter.deleteSession(token)
            }
          }
        }
        throw new Error('payload-access-suite: sessions kept appearing while revoking; try again')
      })
    },
  }
}
