import { describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const root = resolve(import.meta.dir, '../..')
const boundaryCheck = resolve(root, 'scripts/check-boundaries.mjs')

function cruise(files: Record<string, string>): { status: number | null; output: string } {
  const project = mkdtempSync(join(tmpdir(), 'payload-access-suite-architecture-'))
  try {
    writeFileSync(
      join(project, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          baseUrl: '.',
          paths: { '#accessSuite/*': ['src/*'] },
        },
        include: ['src/**/*'],
      })
    )
    for (const [file, contents] of Object.entries(files)) {
      const target = join(project, file)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, contents)
    }
    const result = spawnSync('node', [boundaryCheck], {
      cwd: project,
      encoding: 'utf8',
    })
    if (result.error) throw result.error
    return {
      status: result.status,
      output: `${result.stdout}\n${result.stderr}`,
    }
  } finally {
    rmSync(project, { recursive: true, force: true })
  }
}

const privateModuleFiles = {
  'src/modules/a/use.ts': `import { value } from '../b/private'; export const result = value`,
  'src/modules/b/private.ts': 'export const value = 1',
  'src/modules/b/index.ts': 'export { value } from "./private"',
}

describe('Dependency Cruiser rules', () => {
  test('rejects a forbidden relative private cross-module import', () => {
    const result = cruise(privateModuleFiles)
    expect(result.status).not.toBe(0)
    expect(result.output).toContain('modules-use-cross-feature-contracts')
  })

  test('rejects the equivalent private cross-module alias import', () => {
    const result = cruise({
      ...privateModuleFiles,
      'src/modules/a/use.ts': `import { value } from '#accessSuite/modules/b/private'; export const result = value`,
    })
    expect(result.status).not.toBe(0)
    expect(result.output).toContain('modules-use-cross-feature-contracts')
  })

  test('rejects unresolved internal aliases', () => {
    const result = cruise({
      'src/plugin/use.ts': `import { missing } from '#accessSuite/not-a-module/missing'; export { missing }`,
    })
    expect(result.status).not.toBe(0)
    expect(result.output).toContain('no-unresolved-internal-dependencies')
  })

  test('rejects executable import cycles', () => {
    const result = cruise({
      'src/shared/a.ts': `import { b } from './b'; export const a = b`,
      'src/shared/b.ts': `import { a } from './a'; export const b = a`,
    })
    expect(result.status).not.toBe(0)
    expect(result.output).toContain('no-circular-runtime-dependencies')
  })

  test('rejects a feature cycle without a file-level cycle', () => {
    const result = cruise({
      'src/modules/a/index.ts': 'export const a = 1',
      'src/modules/a/use.ts': "export { b } from '#accessSuite/modules/b'",
      'src/modules/b/index.ts': 'export const b = 2',
      'src/modules/b/use.ts': "export { a } from '../a'",
    })
    expect(result.status).toBe(1)
    expect(result.output).toContain('no-circular-feature-dependencies')
    expect(result.output).not.toContain('no-circular-runtime-dependencies')
  })

  test('rejects production dependencies on test helpers', () => {
    const result = cruise({
      'src/modules/a/use.ts': `import { fixture } from '../../../tests/helpers/fixture'; export { fixture }`,
      'tests/helpers/fixture.ts': 'export const fixture = true',
    })
    expect(result.status).not.toBe(0)
    expect(result.output).toContain('production-does-not-import-tests-or-fixtures')
  })

  test('accepts public module contracts and erased type-only dependencies', () => {
    const result = cruise({
      'src/modules/a/use.ts': `import { value } from '#accessSuite/modules/b'; export const result = value`,
      'src/modules/a/type.ts': `import type { Contract } from '#accessSuite/modules/b'; export type Local = Contract`,
      'src/modules/b/index.ts': `export { value } from './implementation'; export type Contract = { ok: true }`,
      'src/modules/b/implementation.ts': 'export const value = 1',
      'src/modules/b/type.ts': `import type { Local } from '../a/type'; export type Other = Local`,
    })
    expect(result.status).toBe(0)
    expect(result.output).toContain('no dependency violations found')
  })
})
