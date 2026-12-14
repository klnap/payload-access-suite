import { describe, expect, test } from 'bun:test'
import {
  isSuperAdminBootstrapAllowed,
  MISSING_SUPER_ADMIN_PROD_MESSAGE,
} from '../../src/modules/bootstrap/config/bootstrap'

function withEnv(
  values: { NODE_ENV?: string; PAS_BOOTSTRAP?: string | undefined },
  run: () => void | Promise<void>
): Promise<void> {
  const prevNode = process.env.NODE_ENV
  const prevBoot = process.env.PAS_BOOTSTRAP
  if (values.NODE_ENV !== undefined) {
    ;(process.env as { NODE_ENV?: string }).NODE_ENV = values.NODE_ENV
  }
  if (values.PAS_BOOTSTRAP === undefined) delete process.env.PAS_BOOTSTRAP
  else process.env.PAS_BOOTSTRAP = values.PAS_BOOTSTRAP
  return Promise.resolve(run()).finally(() => {
    ;(process.env as { NODE_ENV?: string }).NODE_ENV = prevNode
    if (prevBoot === undefined) delete process.env.PAS_BOOTSTRAP
    else process.env.PAS_BOOTSTRAP = prevBoot
  })
}

describe('Super Admin bootstrap gate', () => {
  test('development permits initial setup', async () => {
    await withEnv({ NODE_ENV: 'development', PAS_BOOTSTRAP: undefined }, () => {
      expect(isSuperAdminBootstrapAllowed()).toBe(true)
    })
  })

  test('production permits setup only with PAS_BOOTSTRAP=1', async () => {
    await withEnv({ NODE_ENV: 'production', PAS_BOOTSTRAP: undefined }, () => {
      expect(isSuperAdminBootstrapAllowed()).toBe(false)
    })
    await withEnv({ NODE_ENV: 'production', PAS_BOOTSTRAP: '1' }, () => {
      expect(isSuperAdminBootstrapAllowed()).toBe(true)
    })
  })

  test('the production error points to the supported CLI and avoids password arguments', () => {
    expect(MISSING_SUPER_ADMIN_PROD_MESSAGE).toContain(
      'payload-access-suite create-super-admin --email'
    )
    expect(MISSING_SUPER_ADMIN_PROD_MESSAGE).not.toContain('--password')
  })
})
