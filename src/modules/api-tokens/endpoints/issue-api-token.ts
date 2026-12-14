import type { Endpoint } from 'payload'
import { API_TOKENS_COLLECTION_SLUG } from '../../../core/rbac/principals'
import { parseJsonBody } from '../../../shared/http/parse-json-body'
import { activeHuman } from '../hooks/api-token-hooks'

/** The only way to create an API Token: sets the server-side issue context that the collection's access and hooks require. */
export function createIssueApiTokenEndpoint(usersSlug: string): Endpoint {
  return {
    path: '/issue',
    method: 'post',
    handler: async (req) => {
      if (!activeHuman(req.user, usersSlug)) {
        return Response.json({ error: 'Forbidden' }, { status: 403 })
      }
      const parsed = await parseJsonBody<{
        name?: unknown
        expiresAt?: unknown
        description?: unknown
        permissions?: unknown
      }>(req)
      if ('response' in parsed) return parsed.response
      const body = parsed.body
      req.context.accessSuiteApiTokenIssue = true
      try {
        const doc = (await req.payload.create({
          collection: API_TOKENS_COLLECTION_SLUG,
          data: {
            name: body.name,
            expiresAt: body.expiresAt,
            description: body.description,
            permissions: body.permissions,
          },
          depth: 0,
          overrideAccess: false,
          req,
        })) as Record<string, unknown>
        const token = doc.createdApiToken
        delete doc.createdApiToken
        delete doc.tokenDigest
        if (typeof token !== 'string') {
          return Response.json({ error: 'Token creation failed' }, { status: 500 })
        }
        return Response.json(
          { doc, token },
          {
            headers: {
              'Cache-Control': 'private, no-store, max-age=0',
              Pragma: 'no-cache',
              'Referrer-Policy': 'no-referrer',
              'X-Content-Type-Options': 'nosniff',
            },
          }
        )
      } catch {
        return Response.json({ error: 'Token creation failed' }, { status: 400 })
      } finally {
        delete req.context.accessSuiteApiTokenIssue
        delete req.context.createdApiToken
      }
    },
  }
}
