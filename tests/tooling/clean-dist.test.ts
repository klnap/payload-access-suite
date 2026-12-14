import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanDist } from '../../scripts/clean-dist'

test('published Tailwind entry scans the compiled package JavaScript', () => {
  const entryPath = new URL('../../src/styles/entry.css', import.meta.url)
  const entry = readFileSync(entryPath, 'utf8')
  const sourceDirective = entry.match(/@source\s+"([^"]+)"/)?.[1]

  expect(sourceDirective).toBe('../**/*.js')
})

test('cleanDist removes stale generated files recursively', () => {
  const root = mkdtempSync(join(tmpdir(), 'payload-access-suite-dist-'))
  const dist = join(root, 'dist')

  try {
    const staleFile = join(dist, 'adapters', 'pg', 'auth-schema.js')
    mkdirSync(join(dist, 'adapters', 'pg'), { recursive: true })
    writeFileSync(staleFile, 'obsolete')

    cleanDist(dist)

    expect(existsSync(dist)).toBe(false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
