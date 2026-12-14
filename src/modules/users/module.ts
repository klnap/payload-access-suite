import type { Module } from '../../plugin/module'

export const users: Module = {
  id: 'users',
  requires: ['auth', 'rbac', 'bootstrap'],
}
