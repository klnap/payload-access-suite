import type { Module } from '../../plugin/module'

export const bootstrap: Module = {
  id: 'bootstrap',
  requires: ['rbac'],
}
