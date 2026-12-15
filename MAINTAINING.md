# Maintaining `@klnap/payload-access-suite`

Access Suite is in maintenance mode. Keep fixes focused and follow [AGENTS.md](./AGENTS.md), the [public contract](./README.md) and the [security policy](./SECURITY.md). A maintenance PR never publishes a package. Only an explicit release instruction authorizes versioning and publication.

## Development and verification

Use Node `^24.22.3 || >=26.13.1`, the Bun version in `package.json`, the committed lockfile and Docker. Run `bun install --frozen-lockfile`. For local development, `bun dev` starts the example with PostgreSQL and Mailpit. Keep developer and production databases out of tests.

Run the same gates as CI, using an isolated example configuration for Knip.

```sh
bun audit
bun audit --audit-level=critical
bun .github/scripts/audit-high.mjs
node --test .github/scripts/release-state.test.mjs
bun run lint
bun run lint:oxlint
bun run typecheck
bun run prepack
bun run test:types
bun run check:boundaries
bun run test
PAYLOAD_SECRET="$(openssl rand -hex 32)" BETTER_AUTH_SECRET="$(openssl rand -hex 32)" bun run knip
bun run check:exports
bun run check:component-exports
bun run verify:package
bun run test:int
```

The first audit reports all findings. CI blocks every critical and every unreviewed high finding. Reassess the exact dependency paths, versions and exposure in [SECURITY.md](./SECURITY.md) when the graph, usage or advisories change. Remove expired exceptions from both the policy and `.github/scripts/audit-high.mjs`. Never broaden an exception to pass CI.

## Release checklist

An authorized agent uses its existing GitHub session for the PR, merge and dispatch. No npm session is needed. Use a clean branch based on current `main`.

1. **Prepare the version.** Include a small Markdown Changeset in `.changeset/` for each consumer-facing change. Run `bun run changeset` or write the equivalent front matter with the package name and `patch`, `minor` or `major`, followed by the consumer impact. Skip repository-only maintenance. Check `bun run changeset status --since=main`, then run `bun run changeset version` once for the authorized release. Review the consumed entries, generated changelog, version and lockfile. Keep the private playground unversioned. Recheck the frozen install.
2. **Review the distribution** using the commands below. Add the new version's pins in the same version PR. Run the gates and clean consumer checks.
3. **Merge through protection.** Commit the reviewed files, push the branch, then run `gh pr create --base main --title "chore(release): version package" --fill` and `gh pr merge --auto --squash --match-head-commit "$(git rev-parse HEAD)"`. Use the agent's GitHub session because [PRs created with the workflow token can require approval to run checks](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow). The branch must be current, discussions resolved, and `verify`, `dependencies`, `analyze` and CodeQL protection satisfied.
4. **Dispatch once.** Wait for merge and successful `ci.yml` and `codeql.yml` push runs on that merge commit. Set `pr` to the version PR number and run the following from the repository. Use `operation=validate` instead for a read-only rehearsal.
5. **Confirm delivery.** Follow the run through final verification. Check the [npm version](https://www.npmjs.com/package/@klnap/payload-access-suite), [immutable release](https://github.com/klnap/payload-access-suite/releases/latest) and clean, synchronized main.

```sh
source_sha=$(gh pr view "$pr" --json mergeCommit --jq .mergeCommit.oid)
git fetch origin main
test "$(git rev-parse origin/main)" = "$source_sha" &&
  version=$(git show "$source_sha:package.json" | jq -er .version) &&
  gh workflow run release.yml --ref main -f operation=publish -f version="$version" -f source="$source_sha"
```

## Distribution review

```sh
version=$(node -p "require('./package.json').version")
pack_dir=$(mktemp -d)
bun pm pack --destination "$pack_dir"
archive="$pack_dir/klnap-payload-access-suite-$version.tgz"
python3 .github/scripts/check-release-archive.py "$archive" "$version"
```

An unpinned version fails and prints two candidate SHA-256 values. Compare the packed manifest and **every added, removed and changed file** against the previous immutable release, including the README and security policy. Investigate unexpected changes. Only after review, append the canonical manifest and sorted member digests to `PINS` in the guard and rerun it. Preserve all earlier pins and the historical manifest normalization. Never repin a published version.

Install the exact tarball into separate clean Bun and npm consumers with compatible peers. Check every export, TypeScript declarations and `payload-access-suite --help`. For production acceptance use `PAS_PACKAGE_TARBALL="$archive" PAS_RUN_UI_E2E=1 PAS_RUN_DEV_WARMUP=0 bun run test:runtime`. This uses disposable PostgreSQL and Mailpit, a packed host, Playwright, HTTP regression tests and the Super Admin CLI. Missing Docker or skipped selected journeys fail qualification. Remove the scratch directory after verification.

## Release controls

[Release](./.github/workflows/release.yml) accepts only a workflow dispatch on public `klnap/payload-access-suite` main. Supply the exact stable version, full source SHA and `validate` (default) or `publish`. Runs serialize. The workflow checks both exact push runs and jobs, packs once, checks pins, exports, publint and declarations, exercises the production host and rechecks SHA-512. Validation of the current published version also verifies its original tag, provenance and assets.

Only the publish job receives `id-token: write`. The [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) must allow direct publication for `klnap/payload-access-suite`, workflow `release.yml`, environment `npm`. The environment allows only the `main` branch. The job checks the downloaded artifact, branch tip and registry again, then publishes with OIDC, provenance and `latest` with lifecycle scripts disabled.

Verification checks registry integrity, the public tarball, npm signatures and attestations, package identity, workflow, ref and source SHA. Only then can the release job create `v<version>` with generated notes, the same tarball, `SHA256SUMS` and `SHA512SUMS`. A separate read-only job verifies immutability, tag commit and downloaded assets.

## Recovery

- **Checks or pins failed.** Diagnose the original failure. Fix source through a PR and qualify the new commit. Never bypass required checks.
- **Interrupted run.** Check `npm view @klnap/payload-access-suite versions dist-tags --json` and the run summary first. Retry failed verification jobs on the original run. If publication may have succeeded, rerun **all** jobs on that run to re-evaluate registry state. A matching current version skips publishing and can finish a missing GitHub Release. A different digest, provenance source, tag or newer stable version blocks delivery. Do not retry publication from a different commit.
- **Identity failure.** Inspect the job's OIDC permission, main policy, public repository, package repository URL and npm publisher identity. For exceptional account diagnosis, `npm trust list @klnap/payload-access-suite --json` may require owner authentication. Restore the exact binding before retrying. Never substitute credentials.
- **Asset failure.** Inspect any draft before retrying. Never overwrite or recreate an immutable release. Escalate an immutable mismatch. To independently verify a published release, use its full commit and the SHA-512 hex digest from qualification with `bash .github/scripts/verify-github-release.sh "$version" "$source_sha" "$sha512"`. For the current latest version also run `bash .github/scripts/verify-registry.sh "$version" "$sha512" "$source_sha"`.

### Registry history

npm created [0.0.0-stage](https://registry.npmjs.org/@klnap%2Fpayload-access-suite/0.0.0-stage) as a public holding version. Its archive contains only a stub manifest and README. An explicit prerelease request can install it. Normal stable ranges exclude it and `latest` points to the operational release. Leave it in place. It is not a pending approval. [Unpublishing](https://docs.npmjs.com/policies/unpublish/) would remove a public version permanently and cannot free that version for reuse.
