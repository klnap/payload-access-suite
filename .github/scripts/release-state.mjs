import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const name = '@klnap/payload-access-suite'

export function releaseState(metadata, version, integrity) {
  const latest = metadata?.['dist-tags']?.latest
  if (
    metadata?.name !== name ||
    !stable.test(version) ||
    !stable.test(latest) ||
    !metadata.versions?.[latest]?.dist?.integrity
  ) {
    throw new Error('Invalid npm package, version or latest tag')
  }
  if (Object.hasOwn(metadata.versions, version)) {
    if (metadata.versions[version]?.dist?.integrity !== integrity || latest !== version) {
      throw new Error('Published archive or latest tag conflicts with the candidate')
    }
    return 'verify'
  }
  const target = version.split('.').map(BigInt)
  for (const existing of Object.keys(metadata.versions).filter((v) => stable.test(v))) {
    const parts = existing.split('.').map(BigInt)
    const index = parts.findIndex((part, i) => part !== target[i])
    if (index === -1 || parts[index] > target[index]) {
      throw new Error('Candidate must advance every published stable version')
    }
  }
  return 'publish'
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { VERSION, SRI, GITHUB_OUTPUT } = process.env
  const response = await fetch('https://registry.npmjs.org/@klnap%2Fpayload-access-suite', {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new Error(`npm returned HTTP ${response.status}`)
  const metadata = await response.json()
  const state = releaseState(metadata, VERSION, SRI)
  process.stdout.write(`Registry decision for ${name}@${VERSION}: ${state}\n`)
  appendFileSync(GITHUB_OUTPUT, `state=${state}\nlatest=${metadata['dist-tags'].latest}\n`)
}
