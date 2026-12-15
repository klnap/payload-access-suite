import { createLocalReq, type Endpoint } from 'payload'
import { API_TOKENS_COLLECTION_SLUG } from '../../../core/rbac/principals'
import { lockInRequestTransaction } from '../../../database/postgres/drizzle-access'
import { advisoryKeyForMaterial } from '../../../database/postgres/locks'
import { parseJsonBody } from '../../../shared/http/parse-json-body'
import { canonicalApiTokenId, deriveApiTokenStatus } from '../domain/api-token'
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
        rotateTokenId?: unknown
      }>(req)
      if ('response' in parsed) return parsed.response
      const body = parsed.body
      const rotateTokenId = body.rotateTokenId
      if (
        rotateTokenId !== undefined &&
        !(
          (typeof rotateTokenId === 'string' &&
            rotateTokenId.length > 0 &&
            rotateTokenId.length <= 256) ||
          (typeof rotateTokenId === 'number' && Number.isSafeInteger(rotateTokenId))
        )
      ) {
        return Response.json({ error: 'API token rotation failed' }, { status: 400 })
      }

      let transactionID: string | number | null = null
      let transactionReq = req
      let sourceTokenId: string | number | undefined
      try {
        let data = {
          name: body.name,
          expiresAt: body.expiresAt,
          description: body.description,
          permissions: body.permissions,
        }

        if (rotateTokenId !== undefined) {
          const canonicalId = canonicalApiTokenId(rotateTokenId as string | number)
          transactionID = await req.payload.db.beginTransaction()
          if (transactionID == null) {
            return Response.json({ error: 'API token rotation failed' }, { status: 500 })
          }
          transactionReq = await createLocalReq(
            {
              context: { ...req.context, accessSuiteApiTokenIssue: true },
              req: {
                context: req.context,
                fallbackLocale: req.fallbackLocale,
                headers: req.headers,
                i18n: req.i18n,
                locale: req.locale,
                payloadAPI: req.payloadAPI,
                query: req.query,
                transactionID,
                url: req.url,
              },
              user: req.user,
            },
            req.payload
          )
          await lockInRequestTransaction(
            transactionReq,
            advisoryKeyForMaterial(`api-token:${canonicalId}`),
            'API token rotation requires a database transaction',
            true
          )
          const current = (await req.payload.findByID({
            collection: API_TOKENS_COLLECTION_SLUG,
            id: canonicalId,
            depth: 0,
            overrideAccess: false,
            req: transactionReq,
            user: req.user,
          })) as Record<string, unknown>
          if (typeof current.id !== 'string' && typeof current.id !== 'number') {
            throw new Error('API token rotation failed')
          }
          sourceTokenId = current.id
          if (deriveApiTokenStatus(current) !== 'active') {
            await req.payload.db.rollbackTransaction(transactionID)
            transactionID = null
            return Response.json({ error: 'API token rotation failed' }, { status: 409 })
          }
          data = {
            name: current.name,
            expiresAt: current.expiresAt,
            description: current.description,
            permissions: current.permissions,
          }
        }

        transactionReq.context.accessSuiteApiTokenIssue = true
        const doc = (await req.payload.create({
          collection: API_TOKENS_COLLECTION_SLUG,
          data,
          depth: 0,
          overrideAccess: false,
          req: transactionReq,
          user: req.user,
        })) as Record<string, unknown>
        const token = doc.createdApiToken
        delete doc.createdApiToken
        delete doc.tokenDigest
        if (typeof token !== 'string') {
          if (transactionID != null) {
            await req.payload.db.rollbackTransaction(transactionID)
            transactionID = null
          }
          return Response.json({ error: 'Token creation failed' }, { status: 500 })
        }
        if (rotateTokenId !== undefined) {
          await req.payload.update({
            collection: API_TOKENS_COLLECTION_SLUG,
            id: sourceTokenId!,
            data: { revoke: true },
            depth: 0,
            overrideAccess: false,
            req: transactionReq,
            user: req.user,
          })
          await req.payload.db.commitTransaction(transactionID!)
          transactionID = null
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
        if (transactionID != null) {
          await req.payload.db.rollbackTransaction(transactionID).catch(() => {})
          transactionID = null
        }
        return Response.json({ error: 'Token creation failed' }, { status: 400 })
      } finally {
        delete transactionReq.context.accessSuiteApiTokenIssue
        delete transactionReq.context.createdApiToken
      }
    },
  }
}
