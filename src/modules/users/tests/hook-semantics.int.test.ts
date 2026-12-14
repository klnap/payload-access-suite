import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { getAccessSuite } from '@klnap/payload-access-suite'
import { handleEndpoints } from 'payload'
import {
  createEditorRole,
  createRbacIntPayload,
  intDatabaseConfigured,
  type RbacIntHandle,
} from '../../../../tests/helpers/rbac-int-payload'
import { ACCESS_SUITE_AUTH_ROUTES } from '../../../shared/paths/auth-routes'
import { bootstrapSuperAdmin } from '../../bootstrap/services/bootstrap-super-admin'

type Event = { stage: string; operation?: string; dryRun: boolean; transactional: boolean }
const events: Event[] = []

describe.skipIf(!intDatabaseConfigured)(
  'host hook execution during provisioning (postgres)',
  () => {
    let handle: RbacIntHandle
    beforeAll(async () => {
      ;(globalThis as { __pasProbe?: unknown }).__pasProbe = (e: Event) => events.push(e)
      handle = await createRbacIntPayload({ extendedUsers: true })
    })
    afterAll(async () => {
      ;(globalThis as { __pasProbe?: unknown }).__pasProbe = undefined
      await handle?.destroy()
    })
    beforeEach(async () => {
      await handle.reset()
      events.length = 0
    })

    const data = { badge: 'B-1' }
    const email = (l: string) => `${l}-${randomBytes(4).toString('hex')}@rbac-int.test`

    const trial = (stage: string) => events.filter((e) => e.dryRun && e.stage === stage).length
    const real = (stage: string) => events.filter((e) => !e.dryRun && e.stage === stage).length
    const afterWrite = ['collection.afterChange', 'collection.afterOperation', 'field.afterChange']

    it('an invitation trial runs the before-write hooks and validation, never the after-write hooks', async () => {
      const roleId = await createEditorRole(handle.payload)
      events.length = 0
      const issued = await getAccessSuite(handle.payload).users.create({
        email: email('invite'),
        firstName: 'A',
        lastName: 'B',
        roleIds: [roleId],
        data,
      })
      // Exercised: what decides whether the user can be created.
      for (const stage of [
        'collection.beforeValidate',
        'collection.beforeChange',
        'field.beforeValidate',
        'field.beforeChange',
      ]) {
        expect(trial(stage), stage).toBe(1)
      }
      // Not exercised: the hooks where hosts send email, call webhooks or write external storage.
      for (const stage of afterWrite) expect(trial(stage), stage).toBe(0)
      // Nothing the host does after a write has happened for a user that does not exist yet.
      for (const stage of ['collection.afterChange', 'field.afterChange'])
        expect(real(stage), stage).toBe(0)

      events.length = 0
      const accepted = await handleEndpoints({
        config: handle.payload.config,
        payloadInstanceCacheKey: handle.cacheKey,
        request: new Request(
          `http://rbac-int.test/api/access-suite/auth${ACCESS_SUITE_AUTH_ROUTES.invitations.accept}`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              invitationId: (issued as { invitationId: string }).invitationId,
              token: new URL((issued as { inviteUrl: string }).inviteUrl).searchParams.get('token'),
              password: 'Cc3!cccccccccc',
            }),
          }
        ),
      })
      expect(accepted.status).toBe(200)
      // The real user: every stage runs, and nothing is marked as a trial.
      expect(events.some((e) => e.dryRun)).toBe(false)
      for (const stage of [
        'collection.beforeValidate',
        'collection.beforeChange',
        'collection.afterChange',
        'field.afterChange',
      ]) {
        expect(real(stage), stage).toBeGreaterThan(0)
      }
    })

    it('a failed trial runs no after-write hook and creates nothing', async () => {
      const roleId = await createEditorRole(handle.payload)
      events.length = 0
      await expect(
        getAccessSuite(handle.payload).users.create({
          email: email('bad'),
          firstName: 'A',
          lastName: 'B',
          roleIds: [roleId],
          data: { badge: 'B-1', probed: 'bad' },
        })
      ).rejects.toThrow()
      // `afterOperation` also fires for the host's ordinary reads (the e-mail lookup), so look at writes only.
      for (const stage of afterWrite) {
        const writes = events.filter(
          (e) => e.stage === stage && !['find', 'count'].includes(e.operation ?? '')
        )
        expect(writes.length, stage).toBe(0)
      }
      expect(
        (
          await handle.payload.find({
            collection: 'invitations',
            limit: 5,
            depth: 0,
            overrideAccess: true,
          })
        ).totalDocs
      ).toBe(0)
    })

    it('SuperAdmin bootstrap validates with the same trial and runs the real hooks afterwards', async () => {
      events.length = 0
      await bootstrapSuperAdmin(handle.payload, {
        email: email('boot'),
        password: 'Aa1!aaaaaaaaaa',
        firstName: 'O',
        lastName: 'W',
        data,
      })
      for (const stage of afterWrite) expect(trial(stage), stage).toBe(0)
      expect(trial('collection.beforeValidate')).toBe(1)
      expect(real('collection.afterChange')).toBeGreaterThan(0)
    })

    it('direct provisioning has no trial: the host before-write hooks run once per write, as natively', async () => {
      const roleId = await createEditorRole(handle.payload)
      events.length = 0
      const address = email('direct')
      await getAccessSuite(handle.payload).users.create({
        email: address,
        firstName: 'A',
        lastName: 'B',
        roleIds: [roleId],
        skipInvite: true,
        idempotencyKey: `k-${address}`,
        data,
      })
      expect(events.some((e) => e.dryRun)).toBe(false)
      // Two writes (create, then the activation update) are two native executions of the host hooks.
      expect(real('collection.beforeValidate')).toBe(2)
      expect(real('collection.afterChange')).toBe(2)
    })
  }
)
