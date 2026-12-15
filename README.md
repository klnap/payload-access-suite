# @klnap/payload-access-suite

[![CI](https://github.com/klnap/payload-access-suite/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/klnap/payload-access-suite/actions/workflows/ci.yml) [![MIT license](https://img.shields.io/badge/license-MIT-blue)](https://github.com/klnap/payload-access-suite/blob/main/LICENSE)

Identity and access management for Payload CMS.

Manage authentication, users, roles, granular permissions, invitations, sessions, and API tokens directly in Payload Admin.

**Maintenance status:** Feature development is complete. The API may change before 1.0. Pin an exact version and review changes before upgrading.

Built on [Payload](https://payloadcms.com/) and [Better Auth](https://better-auth.com/).

![Permission Matrix showing article editing rights, read-only fields and separate publishing controls](https://raw.githubusercontent.com/klnap/payload-access-suite/main/.github/assets/permissions.png)

_In this Permission Matrix, editors can update drafts but cannot publish or delete articles. Featured and Reading Minutes are read-only._

## Table of Contents

- [Features](#features)
- [Requirements](#requirements)
- [Installation](#installation)
- [Quick start](#quick-start)
- [Existing users and credentials](#existing-users-and-credentials)
- [Configuration](#configuration)
- [Modules](#modules)
- [Server API](#server-api)
- [Admin customization](#admin-customization)
- [Transactional emails](#transactional-emails)
- [Internationalization](#internationalization)
- [Security and deployment](#security-and-deployment)
- [Entrypoints](#entrypoints)
- [Playground](#playground)
- [License](#license)

## Features

| Module                                        | Features                                                                           |
| --------------------------------------------- | ---------------------------------------------------------------------------------- |
| [Authentication](#authentication)             | Email and password, email OTP, trusted devices, password recovery                  |
| [Account](#account)                           | Profile, password and personal session management                                  |
| [Users](#users)                               | Provisioning, multiple roles, activation and deactivation                          |
| [Roles & Permissions](#roles-and-permissions) | Granular RBAC, nested field and Blocks permissions, custom models, safe delegation |
| [Invitations](#invitations)                   | Role-based onboarding, expiring links, resend and revocation                       |
| [Sessions](#sessions)                         | Device activity, session management and revocation                                 |
| [API Tokens](#api-tokens)                     | Scoped machine credentials, expiration, rotation and revocation                    |
| [Super Admin](#super-admin)                   | Protected system role and last-administrator protection                            |

## Requirements

| Host                                                                                                   | Supported versions                           |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| Node.js                                                                                                | `^24.22.3 \|\| >=26.13.1`                    |
| `payload`, `@payloadcms/db-postgres`, `@payloadcms/next`, `@payloadcms/translations`, `@payloadcms/ui` | `>=3.94.1 <4`, all at the same exact version |
| `react` and `react-dom`                                                                                | `^19.3.1`                                    |
| Next.js                                                                                                | `>=16.4.5 <17`                               |
| `drizzle-orm`                                                                                          | `>=0.45.2 <0.46`                             |
| PostgreSQL                                                                                             | Required, tested with PostgreSQL 16          |

The reference application uses Node.js 26.13.1, Payload 3.94.2, Next.js 16.4.6, React 19.3.1, and Drizzle ORM 0.45.2. The package is ESM. Bun is optional at runtime.

Use PostgreSQL with `serial` or `uuid` identifiers. Keep the REST API at `/api`. The Admin route is configurable. Access Suite targets one application and authorization domain. Multi-tenancy, external identity federation, public registration, and other database adapters are outside its scope.

## Installation

Use your Payload application’s package manager. These commands pin version `0.1.0`. Use the local runner in the last column for both `payload` and `payload-access-suite`.

| Manager | Install                                                      | Local runner |
| ------- | ------------------------------------------------------------ | ------------ |
| npm     | `npm install --save-exact @klnap/payload-access-suite@0.1.0` | `npx`        |
| pnpm    | `pnpm add --save-exact @klnap/payload-access-suite@0.1.0`    | `pnpm exec`  |
| Yarn    | `yarn add --exact @klnap/payload-access-suite@0.1.0`         | `yarn run`   |
| Bun     | `bun add --exact @klnap/payload-access-suite@0.1.0`          | `bunx`       |

If your application already has users, review [existing users and credentials](#existing-users-and-credentials) before applying migrations.

## Quick start

### 1. Register the plugin

After [installation](#installation), append `accessSuite()` to the existing `plugins` array in `payload.config.ts`. Keep your other plugins and host settings in place.

```ts
import { accessSuite } from '@klnap/payload-access-suite'
import { buildConfig } from 'payload'

export default buildConfig({
  // Existing Payload configuration
  plugins: [accessSuite()],
})
```

Set `admin.user` to the slug of your Admin user collection and `serverURL` to the application’s public origin. Register Access Suite after plugins that add collections, globals, or reusable blocks.

### 2. Prepare the database and Admin

Generate a [Payload migration](https://payloadcms.com/docs/database/migrations) with `payload migrate:create`. Review the changes, especially those affecting existing users. Apply the reviewed migrations and regenerate the import map and types using your [local runner](#installation).

```bash
payload migrate
payload generate:importmap
payload generate:types
```

Access Suite registers its routes, Admin components, translations, and styles automatically. Configure a Payload email adapter before sending invitations, using password recovery, or enabling login codes.

### 3. Create the first Super Admin

From the application directory, run the command for your package manager with an unused email address. Enter the password at the hidden terminal prompt. Never pass it as a command-line argument.

| Manager | Command                                                                                                         |
| ------- | --------------------------------------------------------------------------------------------------------------- |
| npm     | `npx payload-access-suite create-super-admin --email admin@example.com --first-name Jane --last-name Doe`       |
| pnpm    | `pnpm exec payload-access-suite create-super-admin --email admin@example.com --first-name Jane --last-name Doe` |
| Yarn    | `yarn run payload-access-suite create-super-admin --email admin@example.com --first-name Jane --last-name Doe`  |
| Bun     | `bunx payload-access-suite create-super-admin --email admin@example.com --first-name Jane --last-name Doe`      |

The CLI sets `PAS_BOOTSTRAP=1` for its own process. Leave it unset during normal operation. Production startup requires an active Super Admin. See [Super Admin](#super-admin) for custom config paths and required profile fields.

### 4. Sign in and configure access

Sign in to Payload Admin with the new account. Open **Roles**, create a role, and select grants in the Permission Matrix. Open **Invitations** to invite a user with that role. The [editorial workflow](#editorial-workflow) shows how to separate draft editing, publishing, and read-only access.

## Existing users and credentials

Access Suite extends the collection selected by `admin.user`. Keep your application fields and access rules. Review field names and existing data before migrating. Access Suite manages identity, role, activation, and provisioning fields, including `firstName` and `lastName`. If you define either field, use a required, non-localized text field. The plugin disables versioning and trash on this collection.

The plugin replaces the collection’s authentication strategies and disables Payload’s local password strategy, native sessions, API keys, username login, and email verification. Existing Payload password hashes and sessions do not become Better Auth credentials or sessions. The plugin does not automatically migrate credentials or assign roles to existing users.

Plan and test the transition on a copy of the database. Check each user’s required profile fields, activation and provisioning state, and role assignments. For an eligible user without a Better Auth password, use the [password setup flow](#authentication). Use a new address for the first Super Admin.

## Configuration

`accessSuite()` enables all eight modules. Pass an `AccessSuiteConfig` object to override the defaults. For example, to require a one-time password (OTP) by email and disable machine access, replace the `accessSuite()` call in the quick start with the following.

```ts
accessSuite({
  auth: { emailAndPassword: { otp: true } },
  apiTokens: false,
})
```

| Option        | Purpose                                                       | Default                                                        |
| ------------- | ------------------------------------------------------------- | -------------------------------------------------------------- |
| `secret`      | Independent Access Suite secret                               | Derived from the original Payload secret                       |
| `auth`        | [Authentication](#authentication)                             | Email and password enabled, OTP disabled                       |
| `session`     | [Session lifetime and freshness](#sessions)                   | 7-day lifetime, 1-day refresh interval and freshness window    |
| `invitations` | [Invitations](#invitations)                                   | Enabled, 24-hour lifetime                                      |
| `apiTokens`   | [Machine access](#api-tokens)                                 | Enabled, no initial grants                                     |
| `permissions` | [Permission models and matrix](#roles-and-permissions)        | Native resources from the host configuration, no custom models |
| `admin`       | [Admin customization](#admin-customization)                   | Access Hub enabled, no extra footer items                      |
| `email`       | [Transactional emails](#transactional-emails)                 | Built-in templates, delivery via Payload’s email adapter       |
| `rateLimit`   | [Trusted client address resolution](#rate-limits-and-proxies) | No custom source resolver or client IP header configured       |
| `onAudit`     | [Security lifecycle events](#audit-events)                    | No callback                                                    |

The original Payload secret used for key derivation must be a non-blank string of at least 32 characters. An explicit `secret` of the same minimum length overrides derivation. Use cryptographically generated secrets and keep the effective secret stable across application instances.

A non-empty `BETTER_AUTH_SECRETS` environment variable is rejected at startup in both modes. Access Suite uses a single signing secret.

## Modules

Configuration snippets show options for the same `accessSuite()` call. Server examples assume an initialized [Server API](#server-api) and an authorized caller.

### Authentication

Active, provisioned users sign in with email and password. When enabled, email OTP adds a verification step after password validation.

For an eligible account, **Forgot password** sends a reset link if a Better Auth password exists or a setup link if it does not. Both links are single-use. The public response is the same regardless of account existence or delivery outcome.

<p align="center">
  <img src="https://raw.githubusercontent.com/klnap/payload-access-suite/main/.github/assets/login.png" width="43%" alt="Email and password sign-in">
  <img src="https://raw.githubusercontent.com/klnap/payload-access-suite/main/.github/assets/otp.png" width="43%" alt="Six-digit email verification">
</p>

_Sign-in and email verification on mobile._

#### Sign-in and recovery defaults

| Policy                      | Value                  |
| --------------------------- | ---------------------- |
| Login OTP                   | Disabled by default    |
| Verification code           | 6 digits               |
| Code lifetime               | 5 minutes              |
| Incorrect attempts          | 5 per challenge        |
| Resend interval per client  | 30 seconds             |
| Login-code issuance         | 5 per account per hour |
| Trusted device              | Up to 14 days          |
| Password reset / setup link | 1 hour, single-use     |

When OTP is required, the session starts only after successful verification. Trusting a device skips the code on subsequent sign-ins for up to 14 days from enrollment. Signing in again does not extend that deadline. Trust can survive sign-out and ends when the user's session generation rotates. A password is always required.

Passwords supplied for invitation acceptance and Super Admin bootstrap must contain at least 12 characters, including uppercase and lowercase letters, a number, and a symbol.

#### Server API · `api.passwords`

| Operation                                                   | Purpose                                                            |
| ----------------------------------------------------------- | ------------------------------------------------------------------ |
| `set({ userId, password })`                                 | Set a password through authorized server code                      |
| `change({ userId, currentPassword, newPassword, headers })` | Change a password using the current credential and request session |
| `sendReset({ userId, redirectTo? })`                        | Send a password-reset email                                        |
| `sendSet({ userId, redirectTo? })`                          | Send a password-setup email                                        |
| `requestEmail({ email, sourceAddress? })`                   | Request recovery with a generic acknowledgement                    |

`set` and `change` return `{ status: true }`. The email operations return `{ ok: true }` on success. Privileged send operations may reject on delivery failure. Keep custom recovery destinations application-controlled.

### Account

Users can review their profile, check password status and manage personal sessions. Adding a password to an account without one requires a fresh session. Changing an existing password requires the current password and the request session.

![Account tab with profile fields, assigned role and password action](https://raw.githubusercontent.com/klnap/payload-access-suite/main/.github/assets/account.png)

_Account details and password management._

### Users

Access Suite adds role assignments, activation state and account information to your Admin user collection. Application fields, hooks and native access policies remain in force. Authorized administrators can inspect credential status and sessions, change roles, deactivate users and delete individual accounts. User duplication and bulk deletion are disabled.

![Users list with active status, avatar and role assignments](https://raw.githubusercontent.com/klnap/payload-access-suite/main/.github/assets/users.png)

_Users can hold more than one role._

Invite a user with an existing role. Pass application-owned fields through `data` when needed.

```ts
await api.users.create({
  email: 'jane.doe@example.com',
  firstName: 'Jane',
  lastName: 'Doe',
  roleIds: [editorRoleId],
})
```

Use `skipInvite: true` for trusted direct provisioning. At least one valid role is required. Direct provisioning does not create a password credential.

For retry-safe provisioning, supply an `idempotencyKey` with `skipInvite: true`. Keys are scoped to the users collection. Conflicting retries are rejected. Alternatively, supply an explicit `id` where the native Payload configuration supports caller-supplied IDs. These two options are mutually exclusive.

#### Server API · `api.users`

| Operation                                              | Result                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------ |
| `create({ email, firstName, lastName, roleIds, ... })` | `{ id, email }` or `{ email, invitationId, inviteUrl, emailSent }` |
| `setRoles({ userId, roleIds })`                        | `{ ok: true }`                                                     |
| `delete({ userId })`                                   | `{ ok: boolean }`                                                  |
| `hasPasswordLogin({ userId })`                         | `boolean`                                                          |
| `getAuthAccountInsights({ userId })`                   | `{ hasPassword, lastLoginAt }`                                     |

`lastLoginAt` is a string or `null`. Record IDs follow the native Payload identifier strategy.

### Roles and permissions

Role-based access control (RBAC) combines grants from all of a user’s roles. Only explicit `true` grants confer resource permissions. Payload’s own access rules still apply.

#### Editorial workflow

The playground separates draft editing, publishing, and machine access. The opening Permission Matrix illustrates an additional field restriction you can apply to the Content Editor role.

| Role or token           | Access                                                                        | Result                                                                                                   |
| ----------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Content Editor          | Read, create, update and read versions on Articles, without publish or delete | Can save drafts. To make Featured and Reading Minutes read-only, clear Create and Update on both fields. |
| Managing Editor         | Read, update and publish on Articles, among other grants                      | Can review a draft and publish changes allowed by native access rules.                                   |
| Editorial Preview token | Read only on Projects, Categories, Media and Homepage                         | Can fetch preview content but cannot change it or read Articles.                                         |

Check the editor’s other roles for overlapping grants. In the playground, a custom access callback on the Articles field `internalNote` excludes the entire collection from [machine permissions](#machine-permissions).

![Managing Editor role with operation columns and grouped resources in the Permission Matrix](https://raw.githubusercontent.com/klnap/payload-access-suite/main/.github/assets/role.png)

_A role groups permissions by resource. Expand a row to inspect fields._

#### Permission Matrix

Roles and API tokens share the same matrix. Available resources and operations depend on the principal and the administrator’s authority. Scroll horizontally to reach additional operations on narrow screens.

| Resource      | Supported operations                                         |
| ------------- | ------------------------------------------------------------ |
| Collections   | Create, read, update, delete, publish, unlock, read versions |
| Globals       | Read, update, publish, read versions                         |
| Fields        | Create, read, update                                         |
| Custom models | Application-defined operations                               |

Publication requires the `publish` grant for draft-enabled resources. Updating and publishing a document requires both `update` and `publish`. On versioned resources, `readVersions` follows `read`. On auth-enabled collections, `unlock` follows `update`. Field permissions remain subordinate to the applicable entity authority.

#### Field paths and Blocks

Native field paths follow field names, named tabs and block slugs. For example, `layout.hero.links.title` addresses the title in every links row of a hero block under layout. Inline blocks and reusable block references follow the same rule, including nested blocks. Another location such as `sidebar.hero.links.title` has independent permissions. Unnamed tabs, layout wrappers and row positions add no segment. In block slugs, `%` and `.` are encoded as `%25` and `%2E`. Recursive block definitions cannot form a finite permission matrix.

A native field inherits the resource operation when its own flag is missing, unless an ancestor denies it. This also applies to newly added fields and existing grants on block containers. Reordering fields or blocks preserves paths. Review grants when adding sensitive fields, renaming or moving fields, or changing block slugs. Stored paths are not automatically rewritten.

Native access checks share role loading and merged human grants within a request. Role and membership writes invalidate that request's authorization state. Each document still runs its own native access checks. Supply a freshly authenticated user for each request. The synchronous `permissions.can` predicate evaluates only the principal you pass.

#### Safe delegation

Role editing, role assignment, invitations, and API token grants are constrained by the acting administrator's applicable authority. Omitting a field restriction or removing a role that supplied one can restore inherited access. The server checks that resulting authority against the administrator’s grants. Super Admin requires membership in the protected system role.

Invitation and API token list visibility follows the corresponding read grants, not the delegation ceiling. Role holder counts include all holders, even those outside the caller's visible users list. Roles must be updated individually. Bulk updates are refused.

#### Native access control

Payload evaluates its native access policies alongside Access Suite grants.

| Principal   | Effective access                                         |
| ----------- | -------------------------------------------------------- |
| Anonymous   | Explicit native Payload access                           |
| Human user  | Role grants AND native access                            |
| API token   | Token grants AND native access                           |
| Super Admin | Native access, without ordinary role-matrix restrictions |

Native field restrictions and document-level `Where` conditions remain effective. Omitted host policies do not grant anonymous access. Access Suite-managed collections require an Access Suite Admin session for human principals, including the Super Admin, and exclude API tokens.

#### Custom permission models

Extend the same matrix to application-specific views, operations, and fields that are not native Payload resources.

```ts
import { accessSuite, definePermissionModel } from '@klnap/payload-access-suite'

const reports = definePermissionModel({
  id: 'reports',
  label: 'Reports',
  ops: ['read', 'manage'],
  fields: [{ path: 'summary', label: 'Summary', ops: ['read'] }],
})

accessSuite({
  permissions: {
    models: [reports],
  },
})
```

A model accepts a unique `id`, `label`, optional `path`, `ops`, `fieldOps`, `fields`, `category`, `title`, and `order`. Entity operations default to `read`. Field operations are restricted to applicable `create`, `read`, and `update` operations defined by the model. A field can narrow its operations or set `allowUpdate: false`.

`permissions.models` also accepts a callback receiving `{ config }`. Ordered `permissions.extensions` receive `{ models }` and return additional models.

Collection slugs, global slugs, and custom permission model IDs must be unique across the permission catalog. Conflicting resource identifiers are rejected during configuration. No resource-type prefixes are required.

Models register grants, not routes or enforcement. Apply their predicates at your application's authorization boundaries.

#### Matrix customization

Organize collections, globals, and custom models into meaningful sections.

```ts
accessSuite({
  permissions: {
    matrix: {
      categories: [{ id: 'content', title: 'Content' }],
      resources: {
        articles: { category: 'content', title: 'Articles', order: 10 },
      },
    },
  },
})
```

The built-in categories are `resources`, `access`, and `custom`. Titles can be strings or localized maps. Native resource metadata in `custom.accessSuite` and metadata on custom models override matrix resource settings property by property. Categories and ordering affect presentation only.

#### Server API · `api.permissions`

| Method                    | Purpose                                                                                            |
| ------------------------- | -------------------------------------------------------------------------------------------------- |
| `isSuperAdmin(user)`      | Checks membership in the protected system role on a trusted human principal                        |
| `canAccessAdmin(user)`    | Evaluates Admin admission for an active, provisioned human with an Access Suite session and a role |
| `can(user, requirements)` | Evaluates all required resource and field grants                                                   |

All three methods are synchronous, return `boolean` and accept a `PermissionPrincipal`, `null` or `undefined`. In a Payload request handler, evaluate grants on the current principal.

```ts
const { permissions } = getAccessSuite(req.payload)

const canReadSettings = permissions.can(req.user, {
  settings: { read: true },
})

const canPublishReport = permissions.can(req.user, {
  articles: {
    read: true,
    update: ['title', 'description', 'seo.title'],
    publish: true,
  },
  settings: { read: true },
  reports: { manage: true },
})
```

`PermissionRequirements`, exported from the package root, maps resource IDs to operations with values of `true` or non-empty arrays of field paths. Collections, globals, and custom models share the same syntax. Every resource, operation, and listed field must pass (AND).

- An entity requirement of `true` requires the specified operation. For draft-enabled resources, request both `update` and `publish` when evaluating grants for a live update.
- A list of native fields requires the applicable entity grant and authorization for every listed field. Fields inherit the entity grant unless explicitly denied at that field or an ancestor. Creating a Global array item requires the Global's `update` grant.
- Custom model fields require an explicit field grant and the corresponding entity grant. They do not inherit entity permissions.
- Empty objects or field lists, unknown resources, unsupported operations or fields, and malformed requirements return `false`, including for the Super Admin. Super Admin authority does not bypass principal eligibility or the Admin-session requirement for Access Suite-managed collections.
- For machine principals, only their own grants count. Ineligible resources return `false` even if an old grant remains stored.

Use a trusted principal, normally `req.user`, and plain requirements objects and arrays. Unpopulated role IDs do not supply grants.

The evaluator does not authenticate, populate roles, query the database, verify freshness, execute native access callbacks, or evaluate document-level `Where` conditions. It is not a complete authorization decision. Keep native Payload access enforcement in place. Errors raised by the principal propagate to the caller. JavaScript Proxies are unsupported as requirements.

### Invitations

Assign roles and send an invitation by email or share the private link directly. The recipient activates their account through the single-use link. The acceptance screen offers a one-time opportunity to copy or download the generated password.

![Invitation acceptance screen displaying the invited email address and activation button](https://raw.githubusercontent.com/klnap/payload-access-suite/main/.github/assets/invitation.png)

_Activation is tied to the email address on the invitation._

Invitations expire after 24 hours by default. Resending rotates the token. Expired and revoked invitations cannot be redeemed. A failed delivery leaves the invitation pending.

```ts
accessSuite({
  invitations: { expiresIn: 86400 },
})
```

Set `invitations: false` to disable invitations. Durations use seconds.

#### Server API · `api.invitations`

| Operation                                              | Result                                              |
| ------------------------------------------------------ | --------------------------------------------------- |
| `issue({ email, roleIds, reason, ... })`               | `{ invitationId, expiresAt, inviteUrl, emailSent }` |
| `expire({ invitationId })`                             | `{ ok: boolean }`                                   |
| `revoke({ invitationId })`                             | `{ ok: boolean }`                                   |
| `accept({ invitationId, token, password?, request? })` | `InvitationAcceptanceResult`                        |
| `expireStale({ now?, limit? })`                        | `{ scanned, expired, errors }`                      |

Pass `reason: 'create'`, `firstName`, `lastName` and at least one role ID for a new invitation. Use `data` for application fields and `userId` for an existing user. To resend, use `reason: 'resend'` with `invitationId`. Set `sendEmail: false` for link-only issuance. Keep returned links private.

Successful acceptance returns `{ status: true, userId, generatedPassword? }`. Failures return `invalid_password` (with a message), `invalid_invite`, `invalid_token`, `credential_failed`, `provisioning_failed`, or `conflict` in the `error` field.

Acceptance rechecks expiration under the lifecycle lock and commits activation and acceptance together. Credential preparation and token cleanup have separate transaction boundaries. Terminal invitation state prevents replay.

#### Expiration maintenance

Access Suite rejects expired links without a scheduler. To update stale invitation records, call `api.invitations.expireStale()` from your existing job infrastructure. Each batch scans up to 100 records by default. Omit `now` to use the current time. Failures are reported per invitation and do not abort the remaining batch.

### Sessions

Users can review and revoke their own sessions. Authorized administrators can manage another user’s sessions within their delegation ceiling. Only a Super Admin can manage sessions for users without roles. Session views omit bearer credentials.

![Sessions tab showing browser, operating system, address and activity times](https://raw.githubusercontent.com/klnap/payload-access-suite/main/.github/assets/sessions.png)

_The current session is marked alongside device and sign-in details._

Session durations are in seconds.

```ts
accessSuite({
  session: {
    expiresIn: 604800,
    updateAge: 86400,
    freshAge: 86400,
  },
})
```

Sessions last seven days by default, with a one-day refresh interval and a one-day freshness window. Expiration and freshness must be positive, update age may be zero, and freshness cannot exceed expiration.

#### Server API · `api.sessions`

| Operation                             | Result          |
| ------------------------------------- | --------------- |
| `list({ targetUserId, headers })`     | `SessionView[]` |
| `revoke({ targetUserId, sessionId })` | `{ ok: true }`  |
| `revokeAll({ targetUserId })`         | `{ ok: true }`  |

Session IDs are opaque strings. Native Payload logout (`POST /api/<users-slug>/logout`) also ends the Access Suite session. Adding `?allSessions=true` revokes all sessions for the authenticated user. Session revocation takes effect on subsequent authorization checks. An already authorized request may complete. When a session ends, the Admin session-ended flow clears stale state and returns to the configured login route.

### API tokens

API tokens give integrations independent machine access. A new token starts with no grants and inherits no roles from its creator. Set `apiTokens: false` to disable the module.

![Create API token drawer with a name, description, expiration picker and Permission Matrix](https://raw.githubusercontent.com/klnap/payload-access-suite/main/.github/assets/create-token.png)

_The Content Delivery token has Read selected for Homepage. For the SDK example, also select Read on Projects._

Save the secret when it appears. Keep API tokens server-side. Never expose them to browser code, public environment variables, or client bundles.

The credential uses the `pas_` prefix followed by 43 base64url characters. Only a keyed digest is persisted. An invalid Access Suite credential is rejected. API tokens cannot establish a human Admin session.

#### Server-side requests with the Payload SDK

The optional [Payload SDK](https://payloadcms.com/docs/rest-api/overview) calls the remote REST API. It is separate from Payload’s Local API. Install it in the server application making the requests. Match the SDK to the Payload version used to generate your types. These commands use the playground’s version.

| Manager | Command                                           |
| ------- | ------------------------------------------------- |
| npm     | `npm install --save-exact @payloadcms/sdk@3.94.2` |
| pnpm    | `pnpm add --save-exact @payloadcms/sdk@3.94.2`    |
| Yarn    | `yarn add --exact @payloadcms/sdk@3.94.2`         |
| Bun     | `bun add --exact @payloadcms/sdk@3.94.2`          |

Grant only Read on the Projects collection and the Homepage global. Set `PAYLOAD_API_TOKEN` in the server environment, replace the example origin, and import the target application’s generated `Config`.

```ts
import { PayloadSDK } from '@payloadcms/sdk'
import type { Config } from './payload-types'

const token = process.env.PAYLOAD_API_TOKEN
if (!token) throw new Error('PAYLOAD_API_TOKEN is required')

const payload = new PayloadSDK<Config>({
  baseURL: 'https://cms.example.com/api',
  baseInit: {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  },
})

const projects = await payload.find({
  collection: 'projects',
})

const homepage = await payload.findGlobal({
  slug: 'homepage',
})
```

These grants allow both reads. They do not allow updates to Projects or access to Articles.

#### Machine permissions

Machine grants are subject to the same native-access intersection and applicable delegation ceiling as human grants. Identity management, the Auth Store, human-only operations, and Super Admin authority are excluded.

A collection or global with a custom host access callback is ineligible for new machine grants, including nested fields and referenced blocks. Unresolved reusable block references are also ineligible. If a resource becomes ineligible, its existing token grants no longer authorize access and can be removed, but cannot be newly granted. This conservative policy avoids treating arbitrary application access logic as safely delegable.

Custom permission models can support machine grants when their application-owned authorization boundaries enforce them. Do not equate the presence of `req.user` with human authority.

#### Rotation and revocation

![Active Editorial Preview token with expiration, last use, permissions, Rotate and Revoke token controls](https://raw.githubusercontent.com/klnap/payload-access-suite/main/.github/assets/token.png)

_Inspect the integration’s grants and last use before rotating or revoking a token._

| State   | Behavior                                         |
| ------- | ------------------------------------------------ |
| Active  | Can authenticate and be edited                   |
| Expired | Cannot authenticate                              |
| Revoked | Permanently invalid. Revocation takes precedence |

Set an optional expiration when creating a token. You cannot change it later. Update tokens individually. Bulk updates and deletion of active tokens are disabled. Last-use timestamps are updated periodically on a best-effort basis.

- **Rotate** creates a replacement with the same name, description, expiration and grants, then revokes the old token in one transaction. If either operation fails, both changes roll back. Save the replacement secret when it appears after commit and update the integration immediately.
- **Revoke** permanently disables the credential. You can delete the record once it is inactive.

Manage tokens through Payload Admin and the collection’s native issuance endpoint. The Server API has no separate token CRUD namespace.

### Super Admin

Access Suite initializes a protected Super Admin system role in Roles. It grants every valid Access Suite permission, including permissions added by future configuration. Native Payload collection, global, field, and document access policies still apply.

![Protected Super Admin system role with a link to its members](https://raw.githubusercontent.com/klnap/payload-access-suite/main/.github/assets/super-admin.png)

_Use View users to check who holds the protected role._

The [bootstrap command](#quick-start) accepts `--config <path>` for a custom Payload config location and `--data-file <path>` for a JSON file of required application-owned profile fields. Without `--email`, it only ensures the system role exists. Running the command after a Super Admin exists does not add another administrator.

Trusted application code can also call `bootstrapSuperAdmin(payload, { email, password, firstName, lastName, data? })`, which returns `{ roleId, userId, credentialReused }`.

Grant Super Admin on an existing active user through the Roles field or the trusted `api.users.setRoles` operation. Keep the IDs of any ordinary roles the user should retain. Every Super Admin has the same authority. Only an authenticated Super Admin can change protected membership in Admin. Access Suite refuses any operation that would remove, deactivate, or delete the last active Super Admin.

## Server API

```ts
import { getAccessSuite } from '@klnap/payload-access-suite'

const api = getAccessSuite(payload)
```

`getAccessSuite(payload)` synchronously returns the initialized `AccessSuiteApi` for that exact Payload instance, or throws if unavailable. It is available after awaited `getPayload()` and inside Payload's configuration-level `onInit`, not the earlier per-call startup callback.

| Namespace                                   | Operations                                                                              |
| ------------------------------------------- | --------------------------------------------------------------------------------------- |
| [`api.users`](#users)                       | Provision users, replace role assignments, delete users, and inspect credential status. |
| [`api.passwords`](#authentication)          | Set or change passwords and request setup or reset emails.                              |
| [`api.invitations`](#invitations)           | Issue, resend, accept, expire, and revoke invitations.                                  |
| [`api.sessions`](#sessions)                 | List and revoke sessions.                                                               |
| [`api.permissions`](#roles-and-permissions) | Check grants, Admin admission, and Super Admin membership synchronously.                |

The Server API trusts application code. Authenticate and authorize callers before invoking privileged operations. Native Admin and HTTP operations establish their own caller identity and enforce delegation. Server operations do not accept caller-supplied actor objects. Permission predicates are evaluations, not complete access checks.

## Admin customization

Access Suite integrates with the native Admin layout, import map, light and dark themes, and configured Admin base route.

<p align="center">
  <img src="https://raw.githubusercontent.com/klnap/payload-access-suite/main/.github/assets/user-menu.png" width="514" alt="Sidebar user menu with Account, Theme and Log out, showing System, Light and Dark theme options">
</p>

_The sidebar user menu provides access to account settings, theme selection and sign-out._

Hide the Access Hub without disabling security integration, or extend the sidebar user menu.

```ts
accessSuite({
  admin: {
    accessHub: false,
    footer: {
      items: [
        {
          id: 'help',
          type: 'link',
          label: 'Help center',
          href: 'https://example.com/help',
          icon: 'life-buoy',
        },
        {
          id: 'support',
          type: 'action',
          label: 'Support',
          Component: './components/SupportAction#SupportAction',
        },
      ],
    },
  },
})
```

`accessHub` defaults to `true`. Footer items require unique IDs. `account`, `theme`, and `logout` are reserved. Optional icons are `life-buoy` and `external`. Placement accepts `start`, `end` (default), or `{ before: 'account' | 'theme' }` / `{ after: 'account' | 'theme' }`.

Links support Admin-relative paths and absolute HTTP(S) or `mailto:` URLs. Actions use native Payload component references and receive `{ id, label, icon }`. The `/client` entrypoint provides `FooterMenuItem` and `FooterIcon`. Mount persistent overlays outside the transient menu and authorize custom actions on the server.

The `/paths` entrypoint provides `ACCESS_SUITE_AUTH_ROUTES`, `ACCESS_SUITE_AUTH_API_BASE_PATH`, `accessSuiteAuthApiUrl`, `buildAccessSuiteAuthAllowlistRoutes`, `SIGN_OUT_PATH`, and `SESSION_ENDED_PATH`. Authentication is mounted at `/api/access-suite/auth/*`. Other Access Suite root endpoints use `/api/access-suite/*`. API token issuance is `POST /api/api-tokens/issue`. Native `/api/access` remains unchanged.

## Transactional emails

Four built-in templates cover invitations, login OTP, password reset, and password setup. Access Suite renders the messages. Payload delivers them through its configured email adapter.

Password sign-in works without a delivery adapter. Login OTP requires a configured adapter and a successful send operation. Invitation send failures leave invitations pending. Privileged password email operations report failures, while public recovery returns a generic acknowledgement. A successful send is not proof of inbox delivery. Access Suite installs no email queue or retry scheduler.

<p align="center">
  <img src="https://raw.githubusercontent.com/klnap/payload-access-suite/main/.github/assets/invitation-email.png" width="43%" alt="Invitation email with an activation action and expiry time">
  <img src="https://raw.githubusercontent.com/klnap/payload-access-suite/main/.github/assets/reset-email.png" width="43%" alt="Password reset email with a reset action and expiry time">
</p>

_Invitation and password reset emails with their expiration times._

The built-in templates include plain-text alternatives and show the Payload logo in light and dark mode by default. Set `email.logo` to replace it with your own images or to use hosted images for clients that block embedded PNGs.

Customize the appearance without replacing templates.

```ts
accessSuite({
  email: {
    brandName: 'Example Site',
    logo: { src: '/logo.png', srcDark: '/logo-dark.png', alt: 'Example Site' },
    locale: { defaultLocale: 'en' },
    theme: () => ({
      primaryActionColor: '#171717',
      footer: { line: 'Example Site' },
    }),
  },
})
```

| Option       | Behavior                                                                                             |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| `brandName`  | Defaults to the Payload Admin title, then `Payload`                                                  |
| `logo`       | Light/dark wordmarks, alt text, optional width and height. Relative URLs resolve against `serverURL` |
| `locale`     | `defaultLocale` (English by default) and optional recipient resolver                                 |
| `theme`      | Colors and footer, resolved per message                                                              |
| `templates`  | Replace individual templates                                                                         |
| `enrichData` | Provide additional data to individual templates                                                      |

The theme callback receives `{ payload, serverURL, locale, appName }`. Supported colors are `primary`, `muted`, `background`, `surface`, and `primaryActionColor`. Footer fields are `line`, `linkUrl`, and `linkLabel`. Built-in templates use a system font stack.

Replace templates through `email.templates` using `EmailRenderProps<K>` from `/email`.

| Registry key    | Template kind    | Message data (plus `appName`)    |
| --------------- | ---------------- | -------------------------------- |
| `invitation`    | `invitation`     | `inviteUrl`, `expiresAtIso`      |
| `loginOtp`      | `login-otp`      | `otp`, `expiresInMinutes`        |
| `resetPassword` | `reset-password` | `resetUrl`, `expiresAtIso`       |
| `setPassword`   | `set-password`   | `setPasswordUrl`, `expiresAtIso` |

Each template receives `data`, translated `copy`, `brand`, `theme`, optional `locale`, `themeMode`, and `extras`. `enrichData` callbacks use the same registry keys and receive `{ data, payload }`. Their returned records become `extras`.

The `/email` entrypoint exports `resolveEmailRenderContext`, `defaultEmailTheme` and `payloadAdminEmailThemeLight`. Its four typed copy builders are `buildInvitationEmailCopy`, `buildLoginOtpEmailCopy`, `buildResetPasswordEmailCopy`, and `buildSetPasswordEmailCopy`. Individual built-in templates and synthetic preview props have dedicated entrypoints.

## Internationalization

Access Suite ships English Admin and transactional email copy. Extend or override it through Payload's native `i18n.translations`, using `accessSuiteTranslations` from `/i18n` and the `accessSuite` namespace (`rbac`, `views`, `email`). Additional languages require corresponding translations.

Transactional email language is independent of the current Admin language. `email.locale.resolveLocale` receives `{ payload, to, userId, kind }`, where `kind` is `invite`, `otp`, `reset`, or `set-password`. It overrides `defaultLocale` and may return a string or promise. Missing copy uses the applicable host fallback language, host English overrides, and bundled English copy.

## Security and deployment

### Application and database

Use HTTPS and keep the effective secret, public URL, configuration and database consistent across instances. Disable the bootstrap gate after provisioning. Enforce access on custom endpoints and independently delivered assets. Trusted Local API overrides and direct database operations can bypass native policies.

Use transaction-capable PostgreSQL connections with advisory locks. Bound connection acquisition with `connectionTimeoutMillis` and configure database `lock_timeout` and `statement_timeout` values to limit contention.

Access Suite reserves `pas-accounts`, `pas-sessions`, `pas-verifications`, `pas-rate-limits` and, with OTP, `pas-two-factors`. The corresponding tables use `pas_*`. Configuration checks cover recognized host slugs and generated table names. Check independently managed database objects for collisions before applying migrations. Access Suite does not change the schema at startup.

### Secrets and revocation

Keep tokens, session cookies, recovery links and invitation links private. Changing the effective secret invalidates signed sessions, API tokens, pending OTP challenges and trusted-device state. It leaves stored records in place. Passwords and independent recovery, setup and invitation links remain valid under their normal rules. Restoring an old key can restore access. Revoke affected credentials explicitly and isolate database clones.

### Rate limits and proxies

Password recovery allows five requests per mailbox per hour and, when a source is available, 20 per source per hour. Configure `rateLimit.sourceAddress` from trusted proxy data. Invitation validation also uses this resolver. Without a trusted source, mailbox and shared limits still apply but per-source checks are skipped.

Set `rateLimit.clientIpHeader` to a single-valued header overwritten by your proxy for Better Auth IP limits. Use `lastForwardedHop(headers)` only if the proxy guarantees the final address. Apply edge limits to both `POST /api/access-suite/invitations/validate` and `POST /api/access-suite/users/request-password-email`.

### Request security

Cookie-bearing requests with an `Origin` outside Payload’s `csrf` allowlist cannot authenticate through the Access Suite session strategy. For cross-origin frontends, configure both `csrf` and `cors` with allowed origins. Better Auth also performs its own origin checks.

JSON endpoints accept `application/json` and `application/*+json`, including media-type parameters. Unsupported media types return `415`. Bodies over 64 KiB return `413`.

### Audit events

`onAudit` receives typed security lifecycle events.

| Event                      | Additional fields            |
| -------------------------- | ---------------------------- |
| `password_reset_requested` | `userId`, `actor`, `channel` |
| `set_password_requested`   | `userId`, `actor`, `channel` |
| `set_password_completed`   | `userId`, `actor: null`      |
| `ba-api-error`             | `message`                    |

Channels are `self_service`, `admin`, and `server`. Actor attribution is established by Access Suite and may be absent where supported. Keep the callback non-throwing and treat diagnostic messages as potentially sensitive. Audit delivery is not a transactional persistence guarantee. The application owns audit storage and retention.

See [SECURITY.md](https://github.com/klnap/payload-access-suite/blob/main/SECURITY.md) for reporting and incident procedures.

## Entrypoints

| Import subpath                    | Purpose                                                                               |
| --------------------------------- | ------------------------------------------------------------------------------------- |
| Package root                      | Plugin, Server API, permission models, Super Admin bootstrap, configuration and types |
| `/client`                         | Native Admin client component targets and footer components                           |
| `/rsc`                            | Native Admin server component targets                                                 |
| `/paths`                          | Independent route helpers                                                             |
| `/i18n`                           | Translation structure                                                                 |
| `/email`                          | Email rendering types and utilities                                                   |
| `/email/preview-mocks`            | Synthetic email preview props                                                         |
| `/email/templates/invitation`     | Invitation template                                                                   |
| `/email/templates/login-otp`      | Login OTP template                                                                    |
| `/email/templates/reset-password` | Password-reset template                                                               |
| `/email/templates/set-password`   | Password-setup template                                                               |
| `/styles/entry.css`               | Combined stylesheet entry                                                             |
| `/styles/admin.css`               | Admin styles                                                                          |
| `/styles/tailwind.css`            | Generated utilities                                                                   |

Use `payload-access-suite` for the CLI. Import only the public entrypoints above.

## Playground

Explore the populated [local playground](https://github.com/klnap/payload-access-suite/blob/main/example/payload/README.md) with a protected Super Admin, users, roles, granular permissions, invitations, API tokens, sessions, and sample content. The demo uses synthetic data, PostgreSQL, Mailpit, and login OTP.

## License

[MIT](https://github.com/klnap/payload-access-suite/blob/main/LICENSE).
