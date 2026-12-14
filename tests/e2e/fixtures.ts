export const accessSuiteE2eBaseUrl = (process.env.PAS_E2E_BASE_URL ?? 'http://localhost:8010')
  .replace(/\/$/, '')
  .replace('127.0.0.1', 'localhost')

/** Admin base route of a non-root fixture (for example `/admin`); empty when Admin is root-mounted. */
export const accessSuiteAdminRoute = (process.env.PAS_FIXTURE_ADMIN_ROUTE ?? '').replace(/\/$/, '')

export const accessSuiteFixtures = {
  superAdmin: {
    email: 'e2e-super-admin@example.test',
    password: 'E2e-SuperAdmin-9x!Secure',
  },
  reader: {
    email: 'e2e-reader@example.test',
    password: 'E2e-Fixture-9x!',
  },
  recovery: {
    email: 'e2e-recovery@example.test',
    password: 'E2e-Fixture-9x!',
  },
  writer: {
    email: 'e2e-writer@example.test',
    password: 'E2e-Fixture-9x!',
  },
  noroles: {
    email: 'e2e-noroles@example.test',
    password: 'E2e-Fixture-9x!',
  },
} as const
