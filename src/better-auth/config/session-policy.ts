export type SessionPolicyInput = {
  expiresIn?: number
  updateAge?: number
  freshAge?: number
}

/** Validate the supported Better Auth session policy and normalize its seconds-based defaults. */
export function validateSessionPolicy(session?: SessionPolicyInput) {
  for (const [key, value] of Object.entries(session ?? {})) {
    if (key !== 'expiresIn' && key !== 'updateAge' && key !== 'freshAge') {
      throw new Error(`session.${key} is not configurable through payload-access-suite`)
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`session.${key} must be a finite number of seconds`)
    }
  }
  const expiresIn = typeof session?.expiresIn === 'number' ? session.expiresIn : 60 * 60 * 24 * 7
  const updateAge = typeof session?.updateAge === 'number' ? session.updateAge : 60 * 60 * 24
  const freshAge = typeof session?.freshAge === 'number' ? session.freshAge : 60 * 60 * 24
  if (expiresIn <= 0) throw new Error('session.expiresIn must be > 0')
  if (updateAge < 0) throw new Error('session.updateAge must be >= 0')
  if (freshAge <= 0) throw new Error('session.freshAge must be > 0')
  if (freshAge > expiresIn) throw new Error('session.freshAge must be <= expiresIn')
  return { expiresIn, updateAge, freshAge }
}
