import type { PayloadRequest } from 'payload'

const API_TOKEN_LAST_USED_THROTTLE_MS = 5 * 60 * 1000

export function recordApiTokenUse(args: {
  req: PayloadRequest
  doc: Record<string, unknown>
  now?: number
}): void {
  const { req, doc } = args
  const now = args.now ?? Date.now()
  const lastUsedAt =
    doc.lastUsedAt instanceof Date
      ? doc.lastUsedAt.getTime()
      : Date.parse(String(doc.lastUsedAt ?? ''))
  if (Number.isFinite(lastUsedAt) && now - lastUsedAt < API_TOKEN_LAST_USED_THROTTLE_MS) return
  if (doc.id === undefined || doc.id === null) return
  void req.payload.db
    .updateOne({
      collection: 'api-tokens',
      id: doc.id as number | string,
      data: { lastUsedAt: new Date(now) },
    })
    .catch(() => {
      req.payload.logger.warn('payload-access-suite: could not update API token lastUsedAt')
    })
}
