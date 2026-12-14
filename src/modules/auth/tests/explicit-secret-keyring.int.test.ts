import { afterEach, describe, expect, it } from 'bun:test'
import {
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'

const EXPLICIT_SECRET = 'explicit-secret-for-keyring-test-32chars'

describe.skipIf(!intDatabaseConfigured)(
  'an explicit secret is the only session signing root',
  () => {
    const previous = process.env.BETTER_AUTH_SECRETS
    let handle: RbacIntHandle | undefined

    afterEach(async () => {
      if (previous === undefined) delete process.env.BETTER_AUTH_SECRETS
      else process.env.BETTER_AUTH_SECRETS = previous
      await handle?.destroy()
      handle = undefined
    })

    it('refuses to start when an upstream keyring would override the explicit secret', async () => {
      process.env.BETTER_AUTH_SECRETS = '1:dummy-keyring-secret-that-is-long-enough-0001'
      await expect(
        createRbacIntPayload({ secret: EXPLICIT_SECRET }).then((created) => {
          handle = created
        })
      ).rejects.toThrow(/BETTER_AUTH_SECRETS/)
    })
  }
)
