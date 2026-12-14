import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** @param {string | URL} [distPath] */
export function cleanDist(distPath = new URL('../dist/', import.meta.url)) {
  rmSync(distPath, { recursive: true, force: true })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cleanDist()
}
