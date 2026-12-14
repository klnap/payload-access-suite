import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const appDir = resolve(fileURLToPath(new URL('..', import.meta.url)))
const composeFile = resolve(appDir, 'compose.yaml')
const args = process.argv.slice(2)
const composeArgs = ['-p', 'pas-playground', '-f', composeFile, ...args]
const composeEnv = Object.fromEntries(
  readFileSync(resolve(appDir, '.env'), 'utf8')
    .split(/\r?\n/)
    .flatMap((line) => {
      const match = line.match(/^\s*(PAS_PLAYGROUND_DB_(?:PASSWORD|PORT))\s*=\s*(.*?)\s*$/)
      return match ? [[match[1], match[2].replace(/^['"]|['"]$/g, '')]] : []
    })
)
const wsl =
  process.platform !== 'win32' &&
  (() => {
    try {
      return /microsoft/i.test(String(spawnSync('uname', ['-a'], { encoding: 'utf8' }).stdout))
    } catch {
      return false
    }
  })()
function run(command, commandArgs, extraEnv = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: appDir,
    env: { ...process.env, ...extraEnv },
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}
if (!wsl) {
  run('docker', ['compose', ...composeArgs])
} else {
  const native = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], {
    stdio: 'ignore',
  })
  if (native.status === 0) {
    run('docker', ['compose', ...composeArgs])
  } else {
    // Docker Desktop may expose only the Windows CLI to WSL.
    const windowsPath = spawnSync('wslpath', ['-w', composeFile], { encoding: 'utf8' })
    if (windowsPath.status !== 0)
      throw new Error('Cannot resolve the Compose file for Docker Desktop.')
    run(
      'docker.exe',
      ['compose', '-p', 'pas-playground', '-f', windowsPath.stdout.trim(), ...args],
      {
        ...composeEnv,
        WSLENV: [...Object.keys(composeEnv), process.env.WSLENV].filter(Boolean).join(':'),
      }
    )
  }
}
