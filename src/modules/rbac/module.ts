import type { Module } from '../../plugin/module'
import { createRolesCollection } from './collections/roles.collection'

export function createRbacModule(...args: Parameters<typeof createRolesCollection>): Module {
  return { id: 'rbac', collections: [createRolesCollection(...args)] }
}
