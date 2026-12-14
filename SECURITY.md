# Security policy

`@klnap/payload-access-suite` is identity and access management for Payload CMS. This file is the vulnerability-handling policy. The trust model, secure configuration, and operator responsibilities are in the [README security and deployment section](./README.md#security-and-deployment).

## Reporting a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/klnap/payload-access-suite/security/advisories/new). Include the affected version, relevant deployment assumptions, and a minimal synthetic reproduction. Keep exploit details, credentials, production access, and real user records out of public issues.

No supported-version policy, response-time commitment, or independent security audit has been established for this package.

## Invalidating all sessions

Use this when session credentials may have been exposed. It signs out everyone, including Super Admins; passwords, roles, invitations, and content are unchanged. It does not touch API Tokens, pending login challenges, trusted-device records, or outstanding password-reset and set-password links: those live in other tables and stay valid. Revoke tokens in the Admin UI, and rotate the user's session generation (deactivate and reactivate where allowed) to drop their trusted devices.

1. Back up `pas_sessions` and store the backup with the database's access controls. It contains live session tokens; never commit it or paste it into tickets or chat.
2. Record the current count of active rows, and confirm with the operator before continuing.
3. In one transaction, delete the active rows (`DELETE FROM pas_sessions WHERE expires_at > now();`), compare the row count with step 2, and commit only if it matches.
4. Verify that no active rows remain and that a test sign-in creates a new session.

Do not restore the backup afterwards: it brings back the credentials this procedure removed. Remove the cause of the exposure before running it, or users sign in again into the same exposure.

## Upstream dependency advisories

The qualified Payload Lexical host resolved `@payloadcms/richtext-lexical@3.94.2 → @lexical/headless@0.50.0 → happy-dom@20.14.6`. Access Suite has no direct Happy DOM dependency. Review this chain if your host includes Lexical, especially if it parses untrusted HTML or evaluates untrusted modules on the server.

- [GHSA-c8p4-j97h-3vg8](https://github.com/advisories/GHSA-c8p4-j97h-3vg8) affects versions through 20.14.6. The listed fix is 21.0.0.
- [GHSA-834v-8h66-3h79](https://github.com/advisories/GHSA-834v-8h66-3h79) affects versions from 17.0.0 through 21.0.3. The listed fix is 21.0.4.

Choose compatible upstream versions that address the relevant advisories. Verify your resolved dependency graph and execution paths.

The development lockfile also includes Monaco Editor’s pinned DOMPurify 3.4.17 via Payload UI ([template sanitization advisories](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j)) and an older esbuild via Drizzle Kit ([development server advisory](https://github.com/advisories/GHSA-67mh-4wv8-2f99)). Review the resolved host dependencies. CI reports the audit and blocks new high or critical advisories. Remove the three advisory exceptions in CI as upstream pins change.
