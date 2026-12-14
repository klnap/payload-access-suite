# Access Suite local example

A standalone Payload 3 + Next.js application that runs the local `@klnap/payload-access-suite` package. Docker runs its PostgreSQL database and a Mailpit mail sink; Bun and Next run on the host. It is for local development, not a deployment template. The product contract, configuration, and security guidance are in the package [README](../../README.md).

## Start

From the package root:

```sh
bun install
bun dev
```

Open <http://localhost:3010/admin>. `bun dev` prepares the local `.env`, starts PostgreSQL and Mailpit, builds and watches the package, generates Payload's import map, and starts Next. Ctrl+C stops the host processes; database data stays in its named volume. Mail sent by the example (login codes, invitations, recovery) arrives in Mailpit at <http://localhost:8025>.

PostgreSQL binds to `127.0.0.1:55434` by default; set `PAS_PLAYGROUND_DB_PORT` in `example/payload/.env` to change it.

```sh
bun run db:up
bun run db:down   # keeps data
```

To delete only this example's database: `cd example/payload && bun scripts/compose.mjs down -v`.

## Demo data

`bun run seed` (from `example/payload`, with PostgreSQL and Mailpit running, for example after `bun dev` or `bun run db:up`) populates one coherent demonstration organization through supported contracts only. Everything is synthetic (`example.test` addresses, neutral names). It is idempotent: re-running finds each record by its natural key and changes nothing, and an interrupted run resumes.

| Area        | Content                                                                                                                                                                                                                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Super Admin | One protected system role held by Joe Doe (`joe.doe@example.test`), created by the supported bootstrap                                                                                                                                                                                                                   |
| Roles       | Eight ordinary roles with different grants: Operations Manager, Managing Editor, Content Editor, Content Contributor, Designer, Marketing Manager, Integration Engineer, External Reviewer (collection, global and field grants, publication limits, read-only access, the custom `editorial-calendar` permission model) |
| People      | 14 active, awaiting-setup or deactivated people (some with several roles) plus two people who are only invited: 16 identities                                                                                                                                                                                            |
| Invitations | Pending, resent, accepted (two), expired and revoked                                                                                                                                                                                                                                                                     |
| API Tokens  | Six: four active (two with an expiry), one expired, one revoked; least-privilege grants; used once so "last used" is populated; raw values are never printed                                                                                                                                                             |
| Sessions    | Real sign-ins with login codes from Mailpit, from different browser contexts (Joe Doe has three, others one or two)                                                                                                                                                                                                      |
| Content     | Categories, articles (published and draft), projects, site settings and homepage (neutral sample text)                                                                                                                                                                                                                   |

Demo people share the password stored as `PAS_SEED_PASSWORD` in the untracked `example/payload/.env` (generated on first run; `bun dev` keeps it). Sign in as `joe.doe@example.test` (Super Admin); the login code is mailed to Mailpit (<http://localhost:8025>). Login codes are limited to five per account per hour. Wait for the limit to reset before trying again. The seed refuses to run in production or against a non-loopback database, creates Joe Doe as the initial Super Admin only when his account is absent, and renames records created under the earlier demo names in place (same ids and passwords).

## Super Admin

The demo seed creates Joe Doe as the initial Super Admin. For a database without demo data, create the first Super Admin after the first start has created Payload's local schema, and enter the password at the hidden prompt:

```sh
cd example/payload
PAYLOAD_CONFIG_PATH=./payload.config.ts bunx payload-access-suite create-super-admin --email you@example.test
```

The example enables login OTP, so sign-in asks for a code from Mailpit. Generated links and codes are development secrets; do not expose the terminal, Mailpit, or the app to untrusted users.
