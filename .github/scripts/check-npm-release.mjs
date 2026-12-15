const [name, version, sha512, sourceSha, repository] = process.argv.slice(2)
if (
  !/^@[a-z0-9-]+\/[a-z0-9-]+$/.test(name) ||
  !/^\d+\.\d+\.\d+$/.test(version) ||
  !/^[a-f0-9]{128}$/.test(sha512) ||
  !/^[a-f0-9]{40}$/.test(sourceSha) ||
  !/^[a-zA-Z0-9-]+\/[a-zA-Z0-9-]+$/.test(repository)
) {
  throw new Error('Expected: package version archive-sha512 source-commit github-owner/repository')
}

const registry = 'https://registry.npmjs.org'
const expectedIntegrity = `sha512-${Buffer.from(sha512, 'hex').toString('base64')}`

async function fetchMetadata(url) {
  if (new URL(url).origin !== registry) throw new Error('Unexpected registry origin')
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  }).catch((error) => {
    process.stderr.write(`npm request failed: ${error.message}\n`)
  })
  if (!response || response.status === 404 || response.status === 429 || response.status >= 500) {
    return undefined
  }
  if (!response.ok) throw new Error(`npm returned HTTP ${response.status}`)
  return response.json()
}

for (let attempt = 0; attempt < 30; attempt++) {
  const metadata = await fetchMetadata(`${registry}/${encodeURIComponent(name)}`)
  const release = metadata?.versions?.[version]
  if (release && release.dist?.integrity !== expectedIntegrity) {
    throw new Error('Published npm artifact integrity differs from the verified archive')
  }

  const url = release?.dist?.attestations?.url
  if (url && release.dist.signatures?.length && metadata['dist-tags']?.latest === version) {
    const bundle = await fetchMetadata(url)
    if (bundle) {
      const statements = bundle.attestations.map((attestation) =>
        JSON.parse(Buffer.from(attestation.bundle.dsseEnvelope.payload, 'base64').toString('utf8'))
      )
      const matches = statements.some((statement) => {
        const build = statement.predicate?.buildDefinition
        return (
          statement.predicateType === 'https://slsa.dev/provenance/v1' &&
          statement.subject?.some(
            (subject) =>
              subject.name === `pkg:npm/${name.replaceAll('@', '%40')}@${version}` &&
              subject.digest?.sha512 === sha512
          ) &&
          build?.resolvedDependencies?.some(
            (dependency) => dependency.digest?.gitCommit === sourceSha
          ) &&
          build?.externalParameters?.workflow?.repository === `https://github.com/${repository}` &&
          build?.externalParameters?.workflow?.ref === 'refs/heads/main' &&
          build?.externalParameters?.workflow?.path === '.github/workflows/release.yml'
        )
      })
      if (!matches)
        throw new Error('npm provenance does not identify this artifact, source and workflow')
      process.stdout.write(
        `Verified ${name}@${version} integrity, provenance identity and latest tag\n`
      )
      process.exit(0)
    }
  }

  await new Promise((resolve) => setTimeout(resolve, 5_000))
}

throw new Error(
  'npm did not confirm the release before the deadline. Verify the existing release before retrying.'
)
