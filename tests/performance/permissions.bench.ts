import { describe, expect, it } from 'bun:test'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { buildPermissionCatalog } from '../../src/core/rbac/permission-catalog'
import {
  definePermissionModel,
  normalizeRbacRegisterItem,
} from '../../src/core/rbac/register-model'
import {
  pluginCollectionPermission,
  pluginGlobalPermission,
} from '../../src/modules/rbac/access/can'
import { createPermissionEvaluator } from '../../src/modules/rbac/access/permission-requirements'

/**
 * Measures can() against the per-resource evaluators it replaces, on the same principals. Methodology: each case
 * is warmed up, then timed over a fixed number of calls in 7 rounds; the median round is reported in
 * nanoseconds per call. Results are written outside the repository when PAS_BENCH_OUT is set.
 */
const catalog = buildPermissionCatalog({
  collections: [
    {
      slug: 'articles',
      fields: Array.from({ length: 12 }, (_, i) => ({ type: 'text', name: `f${i}` })),
    },
    { slug: 'pages', fields: [{ type: 'text', name: 'title' }] },
  ],
  globals: [{ slug: 'settings', fields: [{ type: 'text', name: 'siteName' }] }],
  models: [
    normalizeRbacRegisterItem(
      definePermissionModel({ id: 'reports', label: 'R', ops: ['read', 'manage'] })
    ),
  ],
})
const can = createPermissionEvaluator(catalog)
const role = (permissions: unknown) => ({ id: 'r', name: 'R', permissions })
const fields = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i}`, { update: true }]))
const grants = {
  collections: { articles: { read: true, update: true, fields }, pages: { read: true } },
  globals: { settings: { read: true } },
  register: { reports: { manage: true } },
}
const one = { type: 'human', isActive: true, roles: [role(grants)] } as never
const four = {
  type: 'human',
  isActive: true,
  roles: [role(grants), role(grants), role(grants), role(grants)],
} as never
const superAdmin = {
  type: 'human',
  isActive: true,
  roles: [{ name: 'Super Admin', pasSystemRole: 'super-admin' }],
} as never
const twelve = Array.from({ length: 12 }, (_, i) => `f${i}`)

const cases: [string, () => unknown, () => unknown][] = [
  [
    'single resource, single operation',
    () => pluginCollectionPermission(one, 'articles', 'read'),
    () => can(one, { articles: { read: true } }),
  ],
  [
    'single resource, several operations',
    () =>
      pluginCollectionPermission(one, 'articles', 'read') &&
      pluginCollectionPermission(one, 'articles', 'update'),
    () => can(one, { articles: { read: true, update: true } }),
  ],
  [
    'several resources of all kinds',
    () =>
      pluginCollectionPermission(one, 'articles', 'read') &&
      pluginCollectionPermission(one, 'pages', 'read') &&
      pluginGlobalPermission(one, 'settings', 'read'),
    () => can(one, { articles: { read: true }, pages: { read: true }, settings: { read: true } }),
  ],
  [
    'twelve fields',
    () => twelve.every(() => pluginCollectionPermission(one, 'articles', 'update')),
    () => can(one, { articles: { update: twelve } }),
  ],
  [
    'four roles, several resources',
    () =>
      pluginCollectionPermission(four, 'articles', 'read') &&
      pluginCollectionPermission(four, 'pages', 'read') &&
      pluginGlobalPermission(four, 'settings', 'read'),
    () => can(four, { articles: { read: true }, pages: { read: true }, settings: { read: true } }),
  ],
  [
    'Super Admin, valid requirements',
    () =>
      pluginCollectionPermission(superAdmin, 'articles', 'read') &&
      twelve.every(() => pluginCollectionPermission(superAdmin, 'articles', 'update')),
    () => can(superAdmin, { articles: { read: true, update: twelve } }),
  ],
]

function nsPerCall(fn: () => unknown, calls = 20000): number {
  for (let i = 0; i < 2000; i++) fn()
  const rounds: number[] = []
  for (let r = 0; r < 7; r++) {
    const start = performance.now()
    for (let i = 0; i < calls; i++) fn()
    rounds.push(((performance.now() - start) * 1e6) / calls)
  }
  return rounds.sort((a, b) => a - b)[3] ?? 0
}

describe('can() performance against the evaluators it replaces', () => {
  it('measures representative cases', { timeout: 300_000 }, async () => {
    const rows = cases.map(([name, old, next]) => ({
      name,
      oldNs: nsPerCall(old),
      newNs: nsPerCall(next),
    }))
    const invalid = nsPerCall(() => can(superAdmin, { nonexistent: { read: true } }))
    const malformed = nsPerCall(() => can(superAdmin, { articles: { read: 1 } } as never))
    const report = { rows, invalidRequirementNs: invalid, malformedRequirementNs: malformed }
    if (process.env.PAS_BENCH_OUT) {
      await mkdir(resolve(process.env.PAS_BENCH_OUT, '..'), { recursive: true })
      await writeFile(process.env.PAS_BENCH_OUT, JSON.stringify(report, null, 2))
    }
    for (const row of rows) expect(Number.isFinite(row.newNs)).toBe(true)
    console.log(JSON.stringify(report, null, 1))
  })
})
