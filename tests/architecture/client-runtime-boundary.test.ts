import { describe, expect, test } from 'bun:test'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'

const srcRoot = join(import.meta.dir, '../../src')

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      out.push(...walk(full))
      continue
    }
    if (
      (name.endsWith('.ts') || name.endsWith('.tsx')) &&
      !/\.(?:test|spec)\.(?:ts|tsx)$/.test(name)
    ) {
      out.push(full)
    }
  }
  return out
}

function fileText(path: string): string {
  return readFileSync(path, 'utf8')
}

function isClientModule(path: string): boolean {
  const text = fileText(path)
  return text.includes("'use client'") || text.includes('"use client"')
}

function staticImportTargets(path: string): string[] {
  const transpiler = new Bun.Transpiler({ loader: path.endsWith('.tsx') ? 'tsx' : 'ts' })
  return transpiler.scanImports(fileText(path)).map((entry) => entry.path)
}

function resolveRelative(fromFile: string, spec: string, root = srcRoot): string | null {
  if (!spec.startsWith('.') && !spec.startsWith('#accessSuite/')) return null
  const base = spec.startsWith('#accessSuite/')
    ? join(root, spec.slice('#accessSuite/'.length))
    : join(fromFile, '..', spec)
  const candidates = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]
  for (const candidate of candidates) {
    try {
      if (/\.[cm]?tsx?$/.test(candidate) && statSync(candidate).isFile()) return candidate
    } catch {
      /* try next */
    }
  }
  return null
}

function collectStaticGraph(entry: string, root = srcRoot): string[] {
  const seen = new Set<string>()
  const stack = [entry]
  while (stack.length) {
    const file = stack.pop()!
    if (seen.has(file)) continue
    // Next replaces Server Action modules with callable client references.
    if (/^\s*(['"])use server\1(?:\s|;|$)/.test(fileText(file))) continue
    seen.add(file)
    for (const spec of staticImportTargets(file)) {
      const resolved = resolveRelative(file, spec, root)
      if (resolved) stack.push(resolved)
    }
  }
  return [...seen]
}

const SERVER_MODULE_BARRELS = new Set([
  'src/modules/auth/index.ts',
  'src/modules/bootstrap/index.ts',
  'src/modules/invitations/index.ts',
  'src/modules/rbac/index.ts',
  'src/modules/sessions/index.ts',
  'src/modules/users/index.ts',
])

function rel(file: string, root = srcRoot): string {
  return `src/${relative(root, file).replaceAll('\\', '/')}`
}

function clientRuntimeViolations(clientFile: string, root = srcRoot): string[] {
  const violations: string[] = []
  for (const reached of collectStaticGraph(clientFile, root)) {
    const reachedPath = rel(reached, root)
    if (SERVER_MODULE_BARRELS.has(reachedPath)) {
      violations.push(`${rel(clientFile, root)} → server barrel ${reachedPath}`)
    }
    if (
      staticImportTargets(reached).some(
        (spec) => spec.startsWith('node:') || spec === 'server-only'
      )
    ) {
      violations.push(`${rel(clientFile, root)} → server import in ${reachedPath}`)
    }
    if (reachedPath === 'src/payload/context/operation-als.ts') {
      violations.push(`${rel(clientFile, root)} → ${reachedPath}`)
    }
  }
  return violations
}

describe('architecture — client runtime boundary', () => {
  test("'use client' graphs do not reach server-only module barrels or node:*", () => {
    const violations: string[] = []

    for (const file of walk(srcRoot)) {
      if (!isClientModule(file)) continue
      violations.push(...clientRuntimeViolations(file))
    }

    expect(violations).toEqual([])
  })

  test('a transitive server import fails while a Server Action boundary remains valid', () => {
    const root = mkdtempSync(join(tmpdir(), 'payload-access-suite-client-boundary-'))
    try {
      const src = join(root, 'src')
      const client = join(src, 'ui/client.tsx')
      const server = join(src, 'server/load.ts')
      const action = join(src, 'server/action.ts')
      for (const file of [client, server, action]) mkdirSync(dirname(file), { recursive: true })
      writeFileSync(
        client,
        `'use client'; import { load } from '../server/load'; import { action } from '../server/action'; export { load, action }`
      )
      writeFileSync(server, `export { readFileSync } from 'node:fs'`)
      writeFileSync(action, `'use server'; export async function action() { return true }`)

      expect(clientRuntimeViolations(client, src)).toContain(
        'src/ui/client.tsx → server import in src/server/load.ts'
      )
      expect(collectStaticGraph(client, src).map((file) => rel(file, src))).not.toContain(
        'src/server/action.ts'
      )
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test('server package entry does not statically reach feature UI modules', () => {
    const entry = join(srcRoot, 'exports/index.ts')
    const uiModules = collectStaticGraph(entry)
      .filter((file) => /\/modules\/[^/]+\/ui\//.test(file))
      .map(rel)

    expect(uiModules).toEqual([])
  })
})
