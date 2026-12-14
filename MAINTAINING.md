# Maintaining `@klnap/payload-access-suite`

Maintainer procedures: quality gates, qualification of the packed archive, and release preparation. Engineering rules are in [AGENTS.md](./AGENTS.md); consumer documentation is in [README.md](./README.md).

## Environment

- Bun with the checked-in `bun.lock`: `bun install --frozen-lockfile`. Node `^24.22.3 || >=26.13.1`.
- Docker is required for PostgreSQL integration, the runtime pipeline, and the example. Never point tests at a developer or production database.
- `example/payload` is a Payload application for local use (`bun dev` from the package root starts its PostgreSQL and Mailpit through Compose). It is not a deployment template.

## Quality gates

```sh
bun run lint
bun run lint:oxlint
bun run typecheck
bun run test:types
bun run knip
bun run check:boundaries
bun run test                 # unit, security, architecture, tooling profiles
bun run test:int             # PostgreSQL integration; starts and removes its own container
bun run prepack
bun run check:exports
bun run check:component-exports
bun run verify:package       # publint --strict and attw
```

`bun scripts/run-test-profile.mjs unit|security|architecture|tooling|integration` runs one profile. `bun run build:styles` regenerates `src/styles/tailwind.css` (generated, not formatted by Biome).

## Qualifying the packed archive

`bun pm pack` produces `klnap-payload-access-suite-<version>.tgz`; `prepack` cleans and rebuilds `dist`. (`bun run check:release` is a dry run that lists the contents and checks exports.) Source imports do not prove packaging, so qualify the exact archive:

```sh
PAS_PACKAGE_TARBALL=$PWD/klnap-payload-access-suite-0.1.0.tgz \
bun run test:runtime
```

The pipeline fails closed: it exits non-zero if Docker is unavailable and if any selected browser journey is skipped. Without `PAS_PACKAGE_TARBALL` the script packs the workspace itself. It starts disposable PostgreSQL and Mailpit containers, installs the archive into `tests/fixtures/admin-host`, checks the host import map, builds and starts the production host on Node, then runs the Playwright journeys (`tests/e2e`), the HTTP host regression (`scripts/host-regression`, which clears the rate-limit table and refuses non-loopback hosts), and the Super Admin bootstrap CLI journey. Set `PAS_TEST_UUID=1` to run the fixture with explicit UUID ids. Run the pipeline under low machine load; a dev-server navigation timeout under heavy load is an environment signal, not a reason to add retries.

Also install the archive in clean Bun and npm projects and confirm that every export resolves and `payload-access-suite` runs.

## Release archive guard

`.github/scripts/check-release-archive.py <archive> <version>` checks package identity, the pinned manifest hash, the pinned hash of every other member, and that every `exports` and `bin` target is in the archive. Any intended change to the distribution (including `README.md` and `SECURITY.md`, which are published) changes the hashes. Compare the new archive with the previous one (added, removed, changed members), confirm every difference is intended, then update the two pinned values in the script. Never repin to make a failing archive pass without that review. A version with no pinned values fails the guard (fail closed): review its archive against the previous one, then add its pins.

## Release

Pushes run verification only. The `npm-bootstrap` and `npm` environments restrict release jobs to reviewed deployments from `main`.

For the first release, only after authorization, set a short-lived, scoped, non-bypass npm write token as the `npm-bootstrap` environment secret `NPM_BOOTSTRAP_STAGE_TOKEN`. Run `stage-first`, remove and revoke the token, check the staged archive and approve it with 2FA on npm. Configure the package’s GitHub Actions trusted publisher for owner `klnap`, repository `payload-access-suite`, workflow `release.yml`, environment `npm`. On the same commit, `publish` verifies an already-approved version without republishing it. It creates the GitHub release with the tarball and checksums only after registry integrity and provenance checks succeed.

- Versioning goes through Changesets (`.changeset/`, `bun run changeset`); `changesets.yml` opens the version pull request. `0.1.0` is the unpublished initial version and is not bumped by routine maintenance.
- `release.yml` is a manual workflow on `main` with the operations `validate`, `stage-first` (initial `0.1.0` only), and `publish`. It requires successful `ci.yml` and `codeql.yml` runs for the exact commit, packs the archive, runs the archive guard, verifies that exact archive in the production host with Playwright, then stages the first release for npm-owner approval (`stage-first`) or publishes through npm Trusted Publishing with provenance (`publish`), and finally verifies the registry artifact with `.github/scripts/check-npm-release.mjs`.
- CI (`ci.yml`) runs the gates above on pushes and pull requests; `codeql.yml` runs CodeQL.
- Do not bump, tag, stage, or publish without explicit authorization after review.
