import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { getAccessSuite } from '@klnap/payload-access-suite'
import { waitForBlockedAdvisoryLock } from '../../../../tests/helpers/deterministic-gate'
import {
  createEditorRole,
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { BA_ADMIN_SESSION_CHANNEL } from '../../../better-auth/security/admin-session'
import { extractPool } from '../../../database/postgres/pg-host'
import type { AdvisoryLock } from '../../../database/postgres/types'
import { getRegisteredHost } from '../../../payload/context/host-registry'
import { bootstrapSuperAdmin } from '../../bootstrap/services/bootstrap-super-admin'

describe.skipIf(!intDatabaseConfigured)(
  'lifecycle operations serialize on the advisory locks they depend on (postgres)',
  () => {
    let handle: RbacIntHandle
    let superAdminId: string

    beforeAll(async () => {
      handle = await createRbacIntPayload()
    })

    afterAll(async () => {
      await handle?.destroy()
    })

    beforeEach(async () => {
      await handle.reset()
      const superAdmin = await bootstrapSuperAdmin(handle.payload, {
        email: 'lock-super-admin@rbac-int.test',
        password: 'Aa1!aaaaaaaaaa',
        firstName: 'Lock',
        lastName: 'Super Admin',
      })
      superAdminId = superAdmin.userId
    })

    const superAdminSession = async () =>
      ({
        ...((await handle.payload.findByID({
          collection: 'users',
          id: superAdminId,
          depth: 1,
          overrideAccess: true,
        })) as object),
        authChannel: BA_ADMIN_SESSION_CHANNEL,
      }) as never

    /** Holds `lock` from outside, starts `operation`, and requires it to queue on a lock before release. */
    async function blocksWhileHeld(lock: AdvisoryLock, operation: () => Promise<unknown>) {
      const host = getRegisteredHost(handle.payload)
      let running: Promise<unknown> | undefined
      await host.withAdvisoryLocks([lock], async () => {
        running = operation()
        running.catch(() => undefined)
        await waitForBlockedAdvisoryLock(extractPool(handle.payload))
      })
      await running
    }

    it('setPassword waits for the user lifecycle lock', async () => {
      const roleId = await createEditorRole(handle.payload)
      const user = (await getAccessSuite(handle.payload).users.create({
        email: 'lock-set-password@rbac-int.test',
        firstName: 'Lock',
        lastName: 'Set Password',
        roleIds: [roleId],
        skipInvite: true,
      })) as { id: string | number }
      const userId = String(user.id)
      await blocksWhileHeld({ kind: 'USER_LIFECYCLE_GUARD', userId }, () =>
        getAccessSuite(handle.payload).passwords.set({ userId, password: 'Bb2!bbbbbbbbbb' })
      )
      expect(await getAccessSuite(handle.payload).users.hasPasswordLogin({ userId })).toBe(true)
    })

    it('a role edit waits for the role guard', async () => {
      const roleId = await createEditorRole(handle.payload)
      const session = await superAdminSession()
      await blocksWhileHeld({ kind: 'ROLE_GUARD', roleId }, () =>
        handle.payload.update({
          collection: 'roles',
          id: roleId,
          data: { name: 'Renamed under lock' } as never,
          user: session,
          overrideAccess: false,
        })
      )
      const role = (await handle.payload.findByID({
        collection: 'roles',
        id: roleId,
        overrideAccess: true,
      })) as { name?: string }
      expect(role.name).toBe('Renamed under lock')
    })

    it('refuses a bulk role update that would read roles before the role guard', async () => {
      const roleId = await createEditorRole(handle.payload)
      const session = await superAdminSession()
      await handle.payload
        .update({
          collection: 'roles',
          where: { id: { equals: roleId } },
          data: { name: 'Renamed in bulk' } as never,
          user: session,
          overrideAccess: false,
        })
        .catch(() => undefined)
      const role = (await handle.payload.findByID({
        collection: 'roles',
        id: roleId,
        overrideAccess: true,
      })) as { name?: string }
      expect(role.name).not.toBe('Renamed in bulk')
    })
  }
)
