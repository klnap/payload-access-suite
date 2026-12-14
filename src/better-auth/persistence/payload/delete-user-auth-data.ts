import type { Payload, PayloadRequest } from 'payload'
import { authStoreSlug } from './auth-store-collections'

/** Better Auth models whose rows belong to one user. Referenced by a plain `userId` column. */
const USER_OWNED_MODELS = ['session', 'account', 'twoFactor'] as const

/**
 * Removes everything the Auth Store holds for a user: sessions, credentials and two-factor secrets.
 * The Auth Store has no foreign keys, so this is what `ON DELETE CASCADE` used to do. Safe to repeat.
 */
export async function deleteUserAuthData(
  payload: Payload,
  userId: string,
  req?: Pick<PayloadRequest, 'transactionID'>
): Promise<void> {
  for (const model of USER_OWNED_MODELS) {
    const collection = authStoreSlug(model)
    if (!payload.collections[collection as never]) {
      // Only the two-factor collection is optional (login OTP). A missing session or account
      // collection would leave live credentials behind, so fail loudly.
      if (model === 'twoFactor') continue
      throw new Error(`payload-access-suite: Auth Store collection "${collection}" is missing`)
    }
    await payload.delete({
      collection: collection as never,
      where: { userId: { equals: userId } },
      depth: 0,
      overrideAccess: true,
      req: req as never,
    })
  }
}
