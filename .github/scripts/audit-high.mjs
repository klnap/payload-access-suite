import { execFileSync } from 'node:child_process'
import lock from '../../bun.lock'

// Bun ignores an advisory across all versions. Withdraw the exception if any copy changes.
const args = ['audit', '--audit-level=high']
function allowReviewedVersion(name, version, ...advisories) {
  const copies = Object.values(lock.packages).filter(([id]) => id.startsWith(`${name}@`))
  if (copies.length && copies.every(([id]) => id === `${name}@${version}`)) {
    for (const id of advisories) args.push('--ignore', id)
  }
}

allowReviewedVersion('happy-dom', '20.14.6', 'GHSA-834v-8h66-3h79', 'GHSA-c8p4-j97h-3vg8')
allowReviewedVersion('dompurify', '3.4.17', 'GHSA-hrxw-jjj6-2g2j')
execFileSync('bun', args, { stdio: 'inherit' })
