import type { AuthStrategy, AuthStrategyResult, Payload } from 'payload'
import {
  API_TOKEN_PRINCIPAL_MARKER,
  API_TOKENS_COLLECTION_SLUG,
} from '../../../core/rbac/principals'
import {
  apiTokenDigestsMatch,
  deriveApiTokenStatus,
  digestApiToken,
  parseApiTokenAuthorization,
} from '../domain/api-token'
import { recordApiTokenUse } from './record-last-used'

type TokenRecord = Record<string, unknown> & { id: string | number }

const rejectedTokenPrincipal = {
  id: 'invalid-api-token',
  collection: API_TOKENS_COLLECTION_SLUG,
  [API_TOKEN_PRINCIPAL_MARKER]: true,
  accessSuiteApiTokenRejected: true,
} as AuthStrategyResult['user']

export function createApiTokenAuthStrategy(secret: string): AuthStrategy {
  return {
    name: 'access-suite-api-token',
    authenticate: async ({ headers, payload, req }) => {
      const authorization = parseApiTokenAuthorization(
        new Headers(headers as HeadersInit).get('authorization')
      )
      if (!authorization.present) return { user: null }
      if (!authorization.token) return { user: rejectedTokenPrincipal }

      try {
        const digest = digestApiToken(authorization.token, secret)
        const token = (await (payload as Payload).db.findOne({
          collection: API_TOKENS_COLLECTION_SLUG,
          where: { tokenDigest: { equals: digest } },
          req,
        })) as TokenRecord | null
        if (
          !token ||
          !apiTokenDigestsMatch(token.tokenDigest, digest) ||
          deriveApiTokenStatus({ revokedAt: token.revokedAt, expiresAt: token.expiresAt }) !==
            'active'
        ) {
          return { user: rejectedTokenPrincipal }
        }

        if (req) recordApiTokenUse({ req, doc: token })
        return {
          user: {
            id: token.id,
            collection: API_TOKENS_COLLECTION_SLUG,
            [API_TOKEN_PRINCIPAL_MARKER]: true,
            isActive: true,
            permissions: token.permissions,
          } as AuthStrategyResult['user'],
        }
      } catch {
        return { user: rejectedTokenPrincipal }
      }
    },
  }
}
