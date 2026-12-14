import {
  bootstrapSuperAdmin,
  getAccessSuite,
  type PermissionPrincipal,
} from '@klnap/payload-access-suite'
import { getPayload } from 'payload'
import config from '../payload.config'

const payload = await getPayload({ config })
const api = getAccessSuite(payload)
const email = 'e2e-super-admin@example.test'
const {
  docs: [existing],
} = await payload.find({
  collection: 'users',
  where: { email: { equals: email } },
  limit: 1,
  depth: 1,
  overrideAccess: true,
})
const superAdmin = existing
  ? { userId: existing.id }
  : await bootstrapSuperAdmin(payload, {
      email,
      firstName: 'Qualification',
      lastName: 'Super Admin',
      password: 'E2e-SuperAdmin-9x!Secure',
    })
if (
  existing &&
  (!api.permissions.isSuperAdmin(existing as unknown as PermissionPrincipal) ||
    existing.isActive !== true ||
    existing.provisioningStatus !== 'none' ||
    !(await api.users.hasPasswordLogin({ userId: existing.id })))
) {
  throw new Error('The packed command did not provision an active Super Admin with a credential')
}
if (
  existing &&
  process.env.PAS_FIXTURE_MINIMAL_USERS !== '1' &&
  (!('jobTitle' in existing) ||
    !('department' in existing) ||
    existing.jobTitle !== 'CLI Qualification' ||
    existing.department !== 'operations')
) {
  throw new Error('The packed command did not persist the application profile from --data-file')
}

const roles = new Map<string, string>()
for (const [name, permissions] of [
  [
    'E2E Reader',
    {
      collections: {
        projects: { read: true, fields: { title: { read: true } } },
        'private-projects': {
          read: true,
          fields: { title: { read: true }, details: { read: true } },
        },
        invitations: { read: true, create: true },
        'api-tokens': { read: true, create: true, update: true },
      },
      globals: {},
      register: {},
    },
  ],
  [
    'E2E Writer',
    {
      collections: { projects: { read: true, create: true, update: true } },
      globals: {},
      register: {},
    },
  ],
  ['E2E No Roles', { collections: {}, globals: {}, register: {} }],
] as const) {
  const role = await payload.create({
    collection: 'roles',
    data: { name, permissions },
    overrideAccess: true,
  })
  roles.set(name, String(role.id))
}

const seedUser = async (
  email: string,
  roleName: string,
  lastName: string,
  data?: Record<string, unknown>
) => {
  const created = await api.users.create({
    email,
    firstName: 'Qualification',
    lastName,
    ...(data && process.env.PAS_FIXTURE_MINIMAL_USERS !== '1' ? { data } : {}),
    roleIds: [roles.get(roleName)!],
    idempotencyKey: `release-qualification:${email}`,
    skipInvite: true,
  })
  if (!('id' in created)) throw new Error('Expected direct user creation')
  await api.passwords.set({ userId: created.id, password: 'E2e-Fixture-9x!' })
}

await seedUser('e2e-reader@example.test', 'E2E Reader', 'Reader')
await seedUser('e2e-junior@example.test', 'E2E Reader', 'Junior')
await seedUser('e2e-writer@example.test', 'E2E Writer', 'Writer', {
  jobTitle: 'Qualification Writer',
  department: 'editorial',
})
await seedUser('e2e-noroles@example.test', 'E2E No Roles', 'No Roles')
await seedUser('e2e-recovery@example.test', 'E2E Reader', 'Recovery')
await api.users.create({
  email: 'e2e-setup@example.test',
  firstName: 'Qualification',
  lastName: 'Password Setup',
  roleIds: [roles.get('E2E Reader')!],
  idempotencyKey: 'release-qualification:setup',
  skipInvite: true,
})

// Exercise trusted operations through the installed package and the real host transport.
const smoke = {
  email: 'api-actor-free@example.test',
  firstName: 'Actor-Free',
  lastName: 'Provisioning',
  roleIds: [roles.get('E2E Reader')!],
  idempotencyKey: 'actor-free-consumer-smoke',
  skipInvite: true as const,
}
const provisioned = await api.users.create(smoke)
const retry = await api.users.create(smoke)
if (!('id' in provisioned) || !('id' in retry) || retry.id !== provisioned.id) {
  throw new Error('Actor-free idempotent retry did not return the same Payload ID')
}
await api.passwords.sendSet({ userId: provisioned.id })
await api.passwords.set({ userId: provisioned.id, password: 'E2e-Fixture-9x!' })
await api.passwords.sendReset({ userId: provisioned.id })
const invitation = await api.invitations.issue({
  email: 'api-actor-free-invite@example.test',
  firstName: 'Actor',
  lastName: 'Free',
  roleIds: smoke.roleIds,
  reason: 'create',
  sendEmail: false,
})
await api.invitations.revoke({ invitationId: invitation.invitationId })
console.log('Packed actor-free create/retry, setup/reset and invitation revoke passed.')

await payload.create({
  collection: 'private-projects',
  data: {
    title: 'Private project fixture',
    details: [
      { blockType: 'private-project-details', summary: 'Visible summary', notes: 'Private notes' },
    ],
  },
  overrideAccess: true,
})
await payload.db.destroy?.()
console.log(`Seeded Super Admin and ${roles.size} roles with 5 active test users.`)
console.log(`Super Admin user id present=${Boolean(superAdmin.userId)}`)
process.exit(0)
