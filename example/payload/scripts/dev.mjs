import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, readFileSync, watch, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packageDir = resolve(appDir, '../..')
const envFile = join(appDir, '.env')

function loadOrCreateEnv() {
  const values = {}
  if (existsSync(envFile)) {
    for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
      if (match) values[match[1]] = match[2].replace(/^['"]|['"]$/g, '')
    }
  }
  for (const line of readFileSync(join(appDir, '.env.example'), 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
    if (match && !(match[1] in values)) values[match[1]] = match[2]
  }
  values.PAYLOAD_SECRET ||= randomBytes(48).toString('base64url')
  values.BETTER_AUTH_SECRET ||= randomBytes(48).toString('base64url')
  values.PAS_PLAYGROUND_DB_PASSWORD ||= randomBytes(32).toString('base64url')
  values.PAS_PLAYGROUND_DB_PORT ||= '55434'
  values.PORT ||= '3010'
  // Keep anything else the developer or the demo seed stored here (for example PAS_SEED_PASSWORD).
  const managed = new Set([
    'PAYLOAD_SECRET',
    'BETTER_AUTH_SECRET',
    'PAS_PLAYGROUND_DB_PASSWORD',
    'PAS_PLAYGROUND_DB_PORT',
    'PORT',
  ])
  const extra = Object.entries(values)
    .filter(([key]) => !managed.has(key))
    .map(([key, value]) => `${key}=${value}`)
  writeFileSync(
    envFile,
    `${[
      '# Local development only; generated secrets are not committed.',
      `PAYLOAD_SECRET=${values.PAYLOAD_SECRET}`,
      `BETTER_AUTH_SECRET=${values.BETTER_AUTH_SECRET}`,
      `PAS_PLAYGROUND_DB_PASSWORD=${values.PAS_PLAYGROUND_DB_PASSWORD}`,
      `PAS_PLAYGROUND_DB_PORT=${values.PAS_PLAYGROUND_DB_PORT}`,
      `PORT=${values.PORT}`,
      ...extra,
    ].join('\n')}\n`,
    { mode: 0o600 }
  )
  chmodSync(envFile, 0o600)
  return {
    ...process.env,
    ...values,
    NODE_ENV: 'development',
    PAYLOAD_CONFIG_PATH: './payload.config.ts',
  }
}

const env = loadOrCreateEnv()
function validatePort(value, name) {
  const port = Number(value)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`${name} must be a port between 1024 and 65535.`)
  }
  return port
}

validatePort(env.PAS_PLAYGROUND_DB_PORT, 'PAS_PLAYGROUND_DB_PORT')
const appPort = validatePort(env.PORT, 'PORT')
const dbOnly = process.argv.includes('--db-only')
const dbDown = process.argv.includes('--db-down')
env.DATABASE_URL = `postgres://pas_playground:${encodeURIComponent(env.PAS_PLAYGROUND_DB_PASSWORD)}@127.0.0.1:${env.PAS_PLAYGROUND_DB_PORT}/pas_playground`
env.SERVER_URL = `http://localhost:${env.PORT}`

let stopping = false
let nextProcess
let buildChain = Promise.resolve()
let pending = false
let restartNext = false
let debounceTimer
const watchers = []
const activeCommands = new Set()
const log = (message) => process.stdout.write(`${message}\n`)
const logError = (message) => process.stderr.write(`${message}\n`)

function signalProcessGroup(child, signal) {
  try {
    process.platform !== 'win32' ? process.kill(-child.pid, signal) : child.kill(signal)
  } catch {}
}

function waitForExit(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
  return new Promise((resolveExit) => child.once('exit', resolveExit))
}

async function stopNext(signal = 'SIGINT') {
  if (!nextProcess?.pid || nextProcess.exitCode !== null) return
  signalProcessGroup(nextProcess, signal)
  await Promise.race([waitForExit(nextProcess), new Promise((r) => setTimeout(r, 5000))])
  if (nextProcess.exitCode === null) signalProcessGroup(nextProcess, 'SIGTERM')
}

function stop(signal, exitCode = 0) {
  if (stopping) return
  stopping = true
  clearTimeout(debounceTimer)
  for (const watcher of watchers) watcher.close()
  for (const child of activeCommands) signalProcessGroup(child, signal)
  const commandExit = Promise.all([...activeCommands].map(waitForExit))
  void Promise.race([commandExit, new Promise((r) => setTimeout(r, 5000))])
    .then(() => stopNext(signal))
    .finally(() => process.exit(exitCode))
}

process.on('SIGINT', () => stop('SIGINT'))
process.on('SIGTERM', () => stop('SIGTERM'))

async function assertAppPortAvailable() {
  await new Promise((resolvePort, rejectPort) => {
    const server = createServer()
    server.once('error', (error) => {
      if (error.code === 'EADDRINUSE')
        rejectPort(
          new Error(`Port ${appPort} is already in use; set PORT in .env to another local port.`)
        )
      else rejectPort(error)
    })
    server.listen(appPort, '127.0.0.1', () =>
      server.close((error) => (error ? rejectPort(error) : resolvePort()))
    )
  })
}

function run(command, args, cwd) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: 'inherit',
      detached: process.platform !== 'win32',
    })
    activeCommands.add(child)
    child.once('error', reject)
    child.once('exit', (code, signal) => {
      activeCommands.delete(child)
      if (code === 0) resolveRun()
      else reject(new Error(`${command} exited ${signal ?? code}`))
    })
  })
}

async function compose(...args) {
  await run('bun', ['scripts/compose.mjs', ...args], appDir)
}

async function buildAccessSuite() {
  await run('bun', ['run', 'build:styles'], packageDir)
  await run('bun', ['run', 'build:dist'], packageDir)
  await run('bun', ['x', 'payload', 'generate:importmap'], appDir)
}

if (!dbOnly && !dbDown) await assertAppPortAvailable()
if (dbDown) {
  await compose('down')
  process.exit(0)
}
await compose('up', '-d', '--wait', 'postgres')
if (dbOnly) process.exit(0)
await compose('up', '-d', 'mailpit')
await buildAccessSuite()

function startNext() {
  nextProcess = spawn(
    'bunx',
    ['next', 'dev', '--turbopack', '--hostname', '127.0.0.1', '--port', env.PORT],
    {
      cwd: appDir,
      env,
      stdio: 'inherit',
      detached: process.platform !== 'win32',
    }
  )
  nextProcess.on('exit', (code, signal) => {
    if (!stopping && code !== 0) {
      logError(`Next dev server exited (${signal ?? code}).`)
      stop(signal ?? 'SIGTERM', 1)
    }
  })
  nextProcess.once('error', (error) => {
    logError(`Could not start Next dev server: ${error.message}`)
    stop('SIGTERM', 1)
  })
}

function enqueueBuild(shouldRestart = false) {
  pending = true
  restartNext ||= shouldRestart
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    buildChain = buildChain.then(async () => {
      while (pending && !stopping) {
        pending = false
        const mustRestart = restartNext
        restartNext = false
        try {
          await buildAccessSuite()
          log('[access-watch] build ready')
          if (mustRestart && nextProcess?.exitCode === null) {
            await stopNext('SIGTERM')
            startNext()
          }
        } catch (error) {
          logError('[access-watch] build failed; keeping last valid package output')
          logError(error instanceof Error ? error.message : String(error))
        }
      }
    })
  }, 120)
}

function onPackageEvent(filename) {
  if (/dist|\.dev-build|\.dist-staging/.test(filename) || filename.includes('tailwind.css')) return
  enqueueBuild(/^(package\.json|tsconfig[^/]*\.json|scripts\/build-dist\.mjs)$/.test(filename))
}

watchers.push(
  watch(join(packageDir, 'src'), { recursive: true }, (_event, filename) =>
    onPackageEvent(String(filename ?? ''))
  )
)
for (const file of [
  'package.json',
  'tsconfig.json',
  'tsconfig.build.json',
  'scripts/build-dist.mjs',
]) {
  try {
    watchers.push(watch(join(packageDir, file), () => onPackageEvent(file)))
  } catch {}
}
startNext()
log(`Payload Access Suite playground: http://localhost:${env.PORT}/admin`)
log('[access-watch] watching Access Suite TypeScript, UI, translations, exports and styles')
