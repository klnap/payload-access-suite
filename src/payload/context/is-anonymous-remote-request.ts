import type { PayloadRequest } from 'payload'

/**
 * True for a REST or GraphQL request that carries no authenticated principal. Access control rejects it, so it must
 * not take row locks first: a queued waiter keeps its pool connection and would let anonymous traffic starve
 * the lock holders that need one. Local API calls (trusted server code) still lock.
 */
export function isAnonymousRemoteRequest(
  req: Pick<PayloadRequest, 'user' | 'payloadAPI'>
): boolean {
  return req.payloadAPI !== 'local' && !req.user
}
