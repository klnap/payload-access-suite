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

## API Token verification

[Code scanning alert 1](https://github.com/klnap/payload-access-suite/security/code-scanning/1) concerns offline guessing of human passwords (CWE-916). The two flows are the generator test and verification of a presented bearer credential. Only the server issues credentials. It generates 32 random bytes, prefixes the Base64URL value and stores an HMAC-SHA-256 digest under a server key. A presented value is used only for indexed lookup, constant-time digest comparison and status checks. It cannot enroll an attacker-chosen verifier. A database-only disclosure lacks the HMAC key. Even with that key, issued values have no human password dictionary. A password hashing work factor would not prevent theft of a bearer credential.

The effective key is the configured Access Suite secret or an HKDF-SHA-256 derivation from the Payload secret. It also secures authentication. Use high-entropy secrets and follow the [rotation guidance](./README.md#security-and-deployment). Changing the key breaks existing token lookup. Reopen this assessment if issuance accepts caller-selected material or the generator, key handling or verification path changes.

## Upstream dependency advisories

The library does not directly depend on or bundle the following packages. Hosts resolve their own peers. The reviewed versions below apply to this repository's lockfile, including the playground and test host. CI reports all advisories, rejects every critical finding and permits only the three high findings listed below at the reviewed versions. Moderate findings remain visible without exceptions. Reassess on a parent or resolved version change, a new use of the affected functionality, or an advisory revision.

### High severity exceptions

- **Happy DOM 20.14.6** via `@payloadcms/richtext-lexical@3.94.2 → @lexical/headless@0.50.0`. [GHSA-c8p4-j97h-3vg8](https://github.com/advisories/GHSA-c8p4-j97h-3vg8) affects versions through 20.14.6. Parsing untrusted HTML can trigger server-side resource requests. The first fix is 21.0.0. [GHSA-834v-8h66-3h79](https://github.com/advisories/GHSA-834v-8h66-3h79) affects 17.0.0 through 21.0.3. Compiling untrusted modules can execute host code. Both require at least 21.0.4 for a complete fix. Lexical is used in the playground and test hosts. No Access Suite use of the headless DOM helper or evaluation of untrusted modules was identified. Hosts using that helper must keep untrusted input away from these paths. The pinned headless package requires `^20.9.0`. A forced major upgrade would break its declared range. Retire both exceptions when Payload adopts a compatible patched Lexical chain.
- **DOMPurify 3.4.17** via `@payloadcms/ui@3.94.2 → @monaco-editor/react@4.7.0 → monaco-editor@0.58.0`. [GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j) affects versions before 3.5.0. With `SAFE_FOR_TEMPLATES`, reparsing sanitized markup and compiling it as a template can restore executable expressions. No such flow was identified in the suite or the inspected Monaco sanitizer. Hosts must avoid compiling untrusted output. Monaco pins and embeds 3.4.17, so overriding the installed dependency alone leaves its embedded copy unchanged. Retire the exception after verifying both copies in a compatible Monaco release.

### Moderate findings

- [GHSA-qm7q-q8h9-jg8q](https://github.com/advisories/GHSA-qm7q-q8h9-jg8q) affects DOMPurify before 3.4.18 in the same template flow. Require at least 3.5.0 to address both advisories.
- [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99) affects esbuild through 0.24.2. The path is `@payloadcms/db-postgres@3.94.2 → drizzle-kit@0.31.7 → @esbuild-kit/esm-loader@2.6.5 → @esbuild-kit/core-utils@3.3.2 → esbuild@0.18.20`. Better Auth also accepts Drizzle Kit as an optional peer. The loader uses transforms. No use of this copy's development server was identified. Do not start it on a maintainer or CI host, as a web page could read responses across origins. The fix in 0.25.0 exceeds the loader utility's `~0.18.20` range. Recheck when the migration tool replaces that loader or before enabling any server.
