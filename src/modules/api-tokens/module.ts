import type { Module } from '../../plugin/module'
import { createApiTokensCollection } from './collections/api-tokens.collection'

export function createApiTokensModule(
  options: Parameters<typeof createApiTokensCollection>[0]
): Module {
  return {
    id: 'api-tokens',
    requires: ['users', 'rbac'],
    collections: [createApiTokensCollection(options)],
  }
}
