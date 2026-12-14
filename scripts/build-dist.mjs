// Non-destructive distribution build. Compiles and post-processes into a staging directory first,
// then publishes each file into `dist/` with a write-then-rename. The live `dist/` is never deleted,
// so entrypoints stay resolvable during watch-mode rebuilds. A failed compile leaves `dist/` untouched.
// Release builds run `clean` first (see `prepack`) so obsolete files are removed.
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const staging = join(root, '.dist-staging')
const dist = join(root, 'dist')

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' })
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed with ${result.status}`)
  }
}

function listFiles(directory) {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)
    return statSync(path).isDirectory() ? listFiles(path) : [path]
  })
}

function publish(from, to) {
  for (const source of listFiles(from)) {
    const target = join(to, relative(from, source))
    mkdirSync(dirname(target), { recursive: true })
    const temporary = `${target}.tmp-${process.pid}`
    copyFileSync(source, temporary)
    renameSync(temporary, target)
  }
}

function removeStylesheetImportsFromDeclarations(directory) {
  for (const file of listFiles(directory).filter((path) => path.endsWith('.d.ts'))) {
    const source = readFileSync(file, 'utf8')
    const output = source.replace(/^import\s+['"][^'"]+\.css['"];?\s*$/gm, '')
    if (output !== source) writeFileSync(file, output)
  }
}

// Staging config: the build config with its outDir pointed at staging. tsc-alias reads its own key
// from the config file, so it is repeated here (top-level keys are not inherited via `extends`).
const stagingConfig = join(root, 'tsconfig.staging.json')
writeFileSync(
  stagingConfig,
  `${JSON.stringify(
    {
      extends: './tsconfig.build.json',
      compilerOptions: { outDir: '.dist-staging' },
      'tsc-alias': { resolveFullPaths: true, resolveFullExtension: '.js' },
    },
    null,
    2
  )}\n`
)

try {
  rmSync(staging, { recursive: true, force: true })
  mkdirSync(staging, { recursive: true })
  // noEmitOnError: a type error emits nothing and throws here, so the live dist is never touched.
  run('bunx', ['tsc', '-p', 'tsconfig.staging.json'])
  removeStylesheetImportsFromDeclarations(staging)
  run('bunx', ['tsc-alias', '-p', 'tsconfig.staging.json'])
  for (const source of listFiles(join(root, 'src')).filter((path) => path.endsWith('.css'))) {
    const target = join(staging, relative(join(root, 'src'), source))
    mkdirSync(dirname(target), { recursive: true })
    cpSync(source, target)
  }
  mkdirSync(dist, { recursive: true })
  publish(staging, dist)
} finally {
  rmSync(staging, { recursive: true, force: true })
  rmSync(stagingConfig, { force: true })
}
