#!/usr/bin/env bash
set -euo pipefail
umask 077

fixture="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
package="$(cd "$fixture/../../.." && pwd)"
scratch="${RUNNER_TEMP:-${TMPDIR:-/tmp}}"
work="$(mktemp -d "$scratch/access-admin.XXXXXXXX")"
results="${PAS_RUNTIME_RESULTS:-$scratch/access-runtime-results}"
mkdir -p "$results"
server=
smtp=
cleanup() {
  local status=$?
  if [[ -n "$smtp" ]]; then docker rm -f "$smtp" >/dev/null 2>&1 || true; fi
  if [[ -n "$server" ]]; then kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; fi
  rm -rf -- "$work"
  return "$status"
}
trap cleanup EXIT

# The acceptance pipeline always runs the packed-production UI journeys; skipped tests fail the run.
export PAS_RUN_UI_E2E=1
export DATABASE_URL="${PAS_TEST_DATABASE_URL:?disposable PostgreSQL required}"
export PAS_E2E_NODE_BINARY="${NVM_BIN:+$NVM_BIN/node}"
if [[ -z "$PAS_E2E_NODE_BINARY" ]]; then
  PAS_E2E_NODE_BINARY="$(command -v node)"
  export PAS_E2E_NODE_BINARY
fi
PAYLOAD_SECRET="$(openssl rand -hex 32)"
export PAYLOAD_SECRET
smtp=$(docker run --rm -d -e MP_MAX_MESSAGES=500 -e MP_ENABLE_CHAOS=1 -e MP_DISABLE_VERSION_CHECK=1 -p 127.0.0.1::1025 -p 127.0.0.1::8025 axllent/mailpit:v1.27.4)
export PAS_TEST_SMTP_PORT="$(docker port "$smtp" 1025/tcp | cut -d: -f2)"
export PAS_TEST_MAILPIT_URL="http://$(docker port "$smtp" 8025/tcp)"
for ((attempt = 0; attempt < 30; attempt++)); do
  if curl -fs -o /dev/null "$PAS_TEST_MAILPIT_URL/readyz"; then break; fi
  sleep 1
done
curl -fs -o /dev/null "$PAS_TEST_MAILPIT_URL/readyz"
export PLAYWRIGHT_JSON_OUTPUT_FILE="$results/playwright.json"

cp -R "$fixture"/{app,components,public,scripts,next.config.ts,payload.config.ts,package.json,tsconfig.json} "$work/"
# Optional non-root Admin mount (for example /admin): the Payload catch-all moves under that segment and the
# run is limited to the focused base-route journey.
admin_route="${PAS_FIXTURE_ADMIN_ROUTE:-}"
admin_route="${admin_route%/}"
if [[ -n "$admin_route" ]]; then
  export PAS_FIXTURE_ADMIN_ROUTE="$admin_route"
  rm -rf "$work/app/(payload)/admin"
  mkdir -p "$work/app/(payload)$admin_route"
  mv "$work/app/(payload)/[[...segments]]" "$work/app/(payload)$admin_route/"
  sed -i "s#'../../importMap.js'#'../../../importMap.js'#" "$work/app/(payload)$admin_route/[[...segments]]/page.tsx"
fi
if [[ -n "${PAS_PACKAGE_TARBALL:-}" ]]; then
  test -f "$PAS_PACKAGE_TARBALL"
  cp -- "$PAS_PACKAGE_TARBALL" "$work/access-suite.tgz"
else
  (
    cd "$package"
    bun pm pack --destination "$work" --quiet
  )
  mv "$work"/klnap-payload-access-suite-*.tgz "$work/access-suite.tgz"
fi
cd "$work"
bun install --lockfile-only
bun install --frozen-lockfile
bun -e 'import config from "./payload.config.ts"; import { generateImportMap } from "payload"; await generateImportMap(await config)'
(
  cd "$package"
  PAYLOAD_CONFIG_PATH="$work/payload.config.ts" \
  PAYLOAD_IMPORT_MAP_PATH="$work/app/importMap.js" \
    bun run check:host-import-map
)
NODE_ENV=development python3 scripts/bootstrap-cli.py
NODE_ENV=development timeout 60s bun scripts/seed.ts
if [[ -z "$admin_route" && "${PAS_RUN_UI_E2E:-0}" == 1 && "${PAS_RUN_DEV_WARMUP:-1}" == 1 ]]; then
  SERVER_URL=http://localhost:8011 node node_modules/next/dist/bin/next dev -H localhost -p 8011 > "$results/dev-server.log" 2>&1 &
  server=$!
  for ((attempt = 0; attempt < 90; attempt++)); do
    if curl --silent --fail --output /dev/null http://localhost:8011/login; then break; fi
    kill -0 "$server"
    sleep 1
  done
  curl --silent --fail --output /dev/null http://localhost:8011/login
  # Compile the auth and Payload API handlers before the first dev-browser sign-in.
  curl --silent --output /dev/null http://localhost:8011/api/users/me || true
  cd "$package"
  PAS_E2E_BASE_URL=http://localhost:8011 \
  PAS_RUN_UI_E2E=1 \
  PLAYWRIGHT_JSON_OUTPUT_FILE="$results/dev-customization-playwright.json" \
    bun --bun run test:e2e \
      --grep 'consumer customization' --workers 1 --retries 0 --trace off \
      --reporter=line,json,./tests/e2e/helpers/fail-on-skips-reporter.ts --output "$results/dev-customization-traces"
  cd "$work"
  kill "$server" 2>/dev/null || true
  wait "$server" 2>/dev/null || true
  server=
fi
SERVER_URL=http://localhost:8010 node node_modules/next/dist/bin/next build
SERVER_URL=http://localhost:8010 node node_modules/next/dist/bin/next start -H localhost -p 8010 > "$results/server.log" 2>&1 &
server=$!
for ((attempt = 0; attempt < 30; attempt++)); do
  if curl --silent --fail --output /dev/null "http://localhost:8010${admin_route}/login"; then break; fi
  kill -0 "$server"
  sleep 1
done
curl --silent --fail --output /dev/null "http://localhost:8010${admin_route}/login"
cd "$package"
if [[ -n "$admin_route" ]]; then
  # shellcheck disable=SC2016
  bun -e 'import { sql } from "bun"; await sql`DELETE FROM pas_rate_limits`; await sql.close()'
  PLAYWRIGHT_JSON_OUTPUT_FILE="$results/admin-base-route-playwright.json" \
    bun --bun run test:e2e \
      --grep 'non-root Admin base route' --workers 1 --retries 0 --trace off \
      --reporter=line,json,./tests/e2e/helpers/fail-on-skips-reporter.ts --output "$results/admin-base-route-traces"
  exit 0
fi
if [[ "${PAS_FIXTURE_MINIMAL_USERS:-0}" == 1 ]]; then
  # A host without application user fields keeps the plain invitation drawer.
  # shellcheck disable=SC2016
  bun -e 'import { sql } from "bun"; await sql`DELETE FROM pas_rate_limits`; await sql.close()'
  PLAYWRIGHT_JSON_OUTPUT_FILE="$results/invite-minimal-playwright.json" \
    bun --bun run test:e2e \
      --grep 'invitation drawer on a host without user fields' --workers 1 --retries 0 --trace off \
      --reporter=line,json,./tests/e2e/helpers/fail-on-skips-reporter.ts --output "$results/invite-minimal-traces"
  exit 0
fi
if [[ -n "${PAS_E2E_FOCUS_GREP:-}" ]]; then
  # Run one named journey against the packed production host (development aid; the full pipeline is the gate).
  # shellcheck disable=SC2016
  bun -e 'import { sql } from "bun"; await sql`DELETE FROM pas_rate_limits`; await sql.close()'
  bun --bun run test:e2e --grep "$PAS_E2E_FOCUS_GREP" --workers 1 --retries 0 --trace off \
    --reporter=line,json,./tests/e2e/helpers/fail-on-skips-reporter.ts --output "$results/focus-traces"
  exit 0
fi
# The reset flow issues a separate test-only recovery credential; clear prior browser limits.
# shellcheck disable=SC2016
bun -e 'import { sql } from "bun"; await sql`DELETE FROM pas_rate_limits`; await sql.close()'
PLAYWRIGHT_JSON_OUTPUT_FILE="$results/recovery-playwright.json" \
  bun --bun run test:e2e \
    --grep 'password recovery completes' --workers 1 --retries 0 --trace off \
    --reporter=line,json,./tests/e2e/helpers/fail-on-skips-reporter.ts --output "$results/recovery-traces"

# Recovery signs in and signs in again after reset. Reset only this disposable fixture's
# account/client buckets so later independent journeys do not inherit those attempts.
# shellcheck disable=SC2016
bun -e 'import { sql } from "bun"; await sql`DELETE FROM pas_rate_limits`; await sql.close()'

if [[ "${PAS_RECOVERY_E2E_ONLY:-0}" == 1 ]]; then
  exit 0
fi

bun --bun run test:e2e \
  --grep 'E01 |E02 Super Admin|E03 footer|E03b deep link|E04 wrong OTP|E05 forgot|E14 reader blocked|E21 noroles|E25' \
  --workers 1 --retries 0 --trace off --reporter=line,json,./tests/e2e/helpers/fail-on-skips-reporter.ts \
  --output "$results/traces"

# The loopback browser contexts share an IP and therefore share the login rate limit.
# Reset only the disposable fixture's rate-limit table between independent scenarios.
# shellcheck disable=SC2016
bun -e 'import { sql } from "bun"; await sql`DELETE FROM pas_rate_limits`; await sql.close()'
PLAYWRIGHT_JSON_OUTPUT_FILE="$results/session-playwright.json" \
  bun --bun run test:e2e \
    --grep 'dual session revoke' --workers 1 --retries 0 --trace off \
    --reporter=line,json,./tests/e2e/helpers/fail-on-skips-reporter.ts --output "$results/session-traces"

PLAYWRIGHT_JSON_OUTPUT_FILE="$results/roles-playwright.json" \
  bun --bun run test:e2e \
    --grep 'Roles permissions matrix' --workers 1 --retries 0 --trace off \
    --reporter=line,json,./tests/e2e/helpers/fail-on-skips-reporter.ts --output "$results/roles-traces"

# Identity names and the host's native profile fields on the exact packed production consumer.
# shellcheck disable=SC2016
bun -e 'import { sql } from "bun"; await sql`DELETE FROM pas_rate_limits`; await sql.close()'
PLAYWRIGHT_JSON_OUTPUT_FILE="$results/user-profile-playwright.json" \
  bun --bun run test:e2e \
    --grep 'user identity and native profile fields' --workers 1 --retries 0 --trace off \
    --reporter=line,json,./tests/e2e/helpers/fail-on-skips-reporter.ts --output "$results/user-profile-traces"

# The invitation drawer renders the host's own user fields through Payload's form.
# shellcheck disable=SC2016
bun -e 'import { sql } from "bun"; await sql`DELETE FROM pas_rate_limits`; await sql.close()'
PLAYWRIGHT_JSON_OUTPUT_FILE="$results/invite-profile-playwright.json" \
  bun --bun run test:e2e \
    --grep 'invitation drawer renders the host user fields' --workers 1 --retries 0 --trace off \
    --reporter=line,json,./tests/e2e/helpers/fail-on-skips-reporter.ts --output "$results/invite-profile-traces"

# Keep the token lifecycle acceptance on the exact packed production consumer too.
# shellcheck disable=SC2016
bun -e 'import { sql } from "bun"; await sql`DELETE FROM pas_rate_limits`; await sql.close()'
PLAYWRIGHT_JSON_OUTPUT_FILE="$results/api-token-playwright.json" \
  bun --bun run test:e2e \
    --grep 'API token issue, disclosure' --workers 1 --retries 0 --trace off \
    --reporter=line,json,./tests/e2e/helpers/fail-on-skips-reporter.ts --output "$results/api-token-traces"

# Clear the disposable fixture's rate limits before the invite activation flow.
# shellcheck disable=SC2016
bun -e 'import { sql } from "bun"; await sql`DELETE FROM pas_rate_limits`; await sql.close()'
PLAYWRIGHT_JSON_OUTPUT_FILE="$results/invitation-playwright.json" \
  bun --bun run test:e2e \
    --grep 'invitation activation completes' --workers 1 --retries 0 --trace off \
    --reporter=line,json,./tests/e2e/helpers/fail-on-skips-reporter.ts --output "$results/invitation-traces"

if [[ "${PAS_RUN_UI_E2E:-0}" == 1 ]]; then
  PAS_RUN_UI_E2E=1 \
  PLAYWRIGHT_JSON_OUTPUT_FILE="$results/customization-playwright.json" \
    bun --bun run test:e2e \
      --grep 'consumer customization' --workers 1 --retries 0 --trace off \
      --reporter=line,json,./tests/e2e/helpers/fail-on-skips-reporter.ts --output "$results/customization-traces"
fi

PLAYWRIGHT_JSON_OUTPUT_FILE="$results/native-email-playwright.json" \
  bun --bun run test:e2e --grep 'native SMTP delivery and failure' \
    --workers 1 --retries 0 --trace off --reporter=line,json,./tests/e2e/helpers/fail-on-skips-reporter.ts

# Browser journeys share a loopback client address; clear only the disposable
# fixture's account/client limits before the independent host regression suite.
# shellcheck disable=SC2016
bun -e 'import { sql } from "bun"; await sql`DELETE FROM pas_rate_limits`; await sql.close()'
PAS_HOST_REGRESSION_CONFIRM_DISPOSABLE=1 \
PAS_HOST_REGRESSION_URL=http://localhost:8010 \
PAS_HOST_REGRESSION_PG_CONTAINER="${PAYLOAD_TEST_POSTGRES_CONTAINER:?disposable PostgreSQL container required}" \
PAS_HOST_REGRESSION_PG_DB=postgres \
PAS_HOST_REGRESSION_EXPECT_IDS="$([[ "${PAS_TEST_UUID:-0}" == 1 ]] && echo uuid || echo serial)" \
  bun run test:host-regression
