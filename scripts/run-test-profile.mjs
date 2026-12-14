import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const profile = process.argv[2]
const testFile = /\.(?:test|spec|int\.test|bench)\.(?:ts|tsx|js|jsx|mjs)$/
function filesUnder(dir) {
  const abs = resolve(root, dir)
  try {
    return readdirSync(abs, { withFileTypes: true }).flatMap((entry) => {
      const path = resolve(abs, entry.name)
      return entry.isDirectory()
        ? filesUnder(relative(root, path))
        : testFile.test(entry.name)
          ? [path]
          : []
    })
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
}
function isIntegration(path) {
  return path.endsWith('.int.test.ts') || path.endsWith('.int.test.tsx')
}
const srcTests = filesUnder('src')
const central = ['tests/security', 'tests/architecture', 'tests/tooling'].flatMap(filesUnder)
let selected
switch (profile) {
  case 'unit':
    selected = [
      ...srcTests.filter((p) => !isIntegration(p) && !p.endsWith('.bench.ts')),
      ...central,
    ]
    break
  case 'integration':
    selected = [
      ...srcTests.filter(isIntegration),
      ...filesUnder('tests/integration').filter(isIntegration),
    ]
    break
  case 'security':
    selected = [
      ...srcTests.filter((p) => !isIntegration(p) && p.includes('.security.')),
      ...filesUnder('tests/security'),
    ]
    break
  case 'architecture':
    selected = filesUnder('tests/architecture')
    break
  case 'tooling':
    selected = filesUnder('tests/tooling')
    break
  case 'bench':
    selected = filesUnder('tests/performance').filter((p) => p.endsWith('.bench.ts'))
    break
  default:
    throw new Error(`Unknown test profile: ${profile}`)
}
if (profile === 'integration' && !process.env.PAS_TEST_DATABASE_URL?.trim()) {
  // Integration suites skip themselves without a database; a skipped acceptance gate must not pass.
  throw new Error(
    'PAS_TEST_DATABASE_URL is required: the integration profile cannot run without PostgreSQL'
  )
}
selected.sort()
if (!selected.length) throw new Error(`No test files selected for profile ${profile}`)
const child = spawnSync(
  'bun',
  [
    'test',
    ...selected,
    ...(profile === 'integration' ? ['--max-concurrency', '1', '--timeout=15000'] : []),
  ],
  { cwd: root, stdio: 'inherit' }
)
if (child.error) throw child.error
process.exit(child.status ?? 1)
