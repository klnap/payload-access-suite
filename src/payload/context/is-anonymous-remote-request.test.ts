import { describe, expect, test } from 'bun:test'
import { buildPermissionCatalog } from '../../core/rbac/permission-catalog'
import { createApiTokensCollection } from '../../modules/api-tokens/collections/api-tokens.collection'
import { createRolesCollection } from '../../modules/rbac/collections/roles.collection'
import { userLifecycleLockHook } from '../../modules/users/collections/patch/lifecycle-guard'
import { isAnonymousRemoteRequest } from './is-anonymous-remote-request'

/** A request whose transaction id cannot be read: any hook that tries to take a lock fails the test. */
function request(kind: { payloadAPI: string; user: unknown }) {
  return {
    ...kind,
    get transactionID(): Promise<never> {
      return Promise.reject(new Error('lock attempted'))
    },
  }
}

type Hook = (args: { args: unknown; operation: string; req: unknown }) => Promise<unknown> | unknown

describe('row locks are not taken for anonymous remote requests', () => {
  test('classifier', () => {
    expect(isAnonymousRemoteRequest({ payloadAPI: 'REST', user: null } as never)).toBe(true)
    expect(isAnonymousRemoteRequest({ payloadAPI: 'GraphQL', user: undefined } as never)).toBe(true)
    expect(isAnonymousRemoteRequest({ payloadAPI: 'REST', user: { id: '1' } } as never)).toBe(false)
    expect(isAnonymousRemoteRequest({ payloadAPI: 'local', user: null } as never)).toBe(false)
  })

  const hooks: [string, Hook][] = [
    ['roles', createRolesCollection().hooks?.beforeOperation?.[0] as Hook],
    [
      'api-tokens',
      createApiTokensCollection({
        catalog: buildPermissionCatalog({}),
        excludedCollections: new Set<string>(),
        register: [],
      } as never).hooks?.beforeOperation?.[0] as Hook,
    ],
    ['users', userLifecycleLockHook() as Hook],
  ]
  for (const [name, hook] of hooks) {
    test(`${name}: an anonymous REST update takes no lock, an authenticated one does`, async () => {
      const args = { args: { id: '1' }, operation: 'update' }
      await expect(
        hook({ ...args, req: request({ payloadAPI: 'REST', user: null }) })
      ).resolves.toBeUndefined()
      await expect(
        hook({ ...args, req: request({ payloadAPI: 'REST', user: { id: 'u' } }) })
      ).rejects.toThrow('lock attempted')
    })
  }
})
