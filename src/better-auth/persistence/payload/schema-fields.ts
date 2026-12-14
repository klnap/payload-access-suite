import type { BetterAuthOptions } from 'better-auth'

type AdditionalFields = NonNullable<
  NonNullable<BetterAuthOptions['verification']>['additionalFields']
>

/**
 * Columns Access Suite adds to Better Auth models. One definition, used by the runtime options
 * and by the Auth Store collections, so the stored schema cannot drift from what Better Auth expects.
 */
export const VERIFICATION_ADDITIONAL_FIELDS = {
  invitationId: {
    type: 'string',
    required: false,
    input: false,
    returned: false,
    unique: true,
  },
  pasSessionGeneration: {
    type: 'string',
    required: false,
    input: false,
    returned: false,
  },
} satisfies AdditionalFields

export const ACCOUNT_ADDITIONAL_FIELDS = {
  pasProvisioningId: {
    type: 'string',
    required: false,
    input: false,
    returned: false,
    unique: true,
  },
} satisfies AdditionalFields

type SessionAdditionalFields = NonNullable<
  NonNullable<BetterAuthOptions['session']>['additionalFields']
>

/** Internal session generation captured when a session is issued; never returned to clients. */
export const SESSION_ADDITIONAL_FIELDS = {
  pasSessionGeneration: {
    type: 'string',
    required: false,
    input: false,
    returned: false,
  },
} satisfies SessionAdditionalFields
