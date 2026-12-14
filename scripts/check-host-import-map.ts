/**
 * Optional host check: component paths in src/ must appear in the host importMap.js.
 * Set PAYLOAD_IMPORT_MAP_PATH to the host file (absolute path).
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  collectActiveComponentReferences,
  validateHostImportMap,
} from './host-import-map-validation'

const importMapPath = process.env.PAYLOAD_IMPORT_MAP_PATH?.trim()
const hostConfigPath = process.env.PAYLOAD_CONFIG_PATH?.trim()

if (!importMapPath || !hostConfigPath) {
  process.stderr.write(
    '[check-host-import-map] NOT EXECUTED: set PAYLOAD_CONFIG_PATH and PAYLOAD_IMPORT_MAP_PATH to the effective host config and generated importMap.js\n'
  )
  process.exit(2)
}

if (!existsSync(importMapPath)) {
  process.stderr.write(`[check-host-import-map] NOT EXECUTED: file not found: ${importMapPath}\n`)
  process.exit(2)
}

const pkgRoot = dirname(dirname(fileURLToPath(import.meta.url)))

function loadRscExportSurface(): Record<string, unknown> {
  const rscPath = join(pkgRoot, 'src/exports/rsc.ts')
  const src = readFileSync(rscPath, 'utf8')
  const names: string[] = []
  const re = /export\s+(type\s+)?\{([^}]+)\}\s+from\s+['"]([^'"]+)['"]/g
  for (const match of src.matchAll(re)) {
    const isTypeOnly = Boolean(match[1])
    const specifiers = match[2]
    if (isTypeOnly || !specifiers) continue

    for (const rawSpecifier of specifiers.split(',')) {
      const specifier = rawSpecifier.trim()
      if (!specifier || specifier.startsWith('type ')) continue

      const [localName, alias] = specifier.split(/\s+as\s+/)
      const exportName = (alias ?? localName)?.trim()
      if (exportName && exportName !== 'default') names.push(exportName)
    }
  }
  return Object.fromEntries(names.map((name) => [name, true]))
}

const client = await import('@klnap/payload-access-suite/client')
const rsc = loadRscExportSurface()
const hostModule = await import(pathToFileURL(resolve(hostConfigPath)).href)
const hostConfig = await hostModule.default
const importMapText = readFileSync(importMapPath, 'utf8')
const errors = validateHostImportMap({
  activeReferences: collectActiveComponentReferences(hostConfig),
  importMapSource: importMapText,
  clientExports: client,
  rscExports: rsc,
})

if (errors.length > 0) {
  for (const error of errors) process.stderr.write(`[check-host-import-map] ${error}\n`)
  process.exit(1)
}
process.stdout.write('[check-host-import-map] Host import map matches package component paths.\n')
