# `@klnap/payload-access-suite`

Identity and access management for Payload CMS.

Access Suite gives your Payload application a complete management experience for human and machine access: sign-in, user administration, roles, permissions, invitations, sessions, API Tokens, and a protected system administrator role.

Manage who can enter the Admin Panel, which content they can edit or publish, which permissions they can delegate, and which integrations can access your API. All from the same Payload application, with its existing database and native access control.

## Why Access Suite

- **Manage access from Payload Admin.** Create roles, assign permissions, onboard users, and revoke access without deploying code for routine permission changes.
- **Protect editorial workflows.** Separate draft editing from publication and control access down to individual fields.
- **Delegate administration safely.** Let authorized administrators manage users and roles without granting authority beyond their own applicable permissions.
- **Control account security.** Provide email/password authentication, optional login OTP, trusted devices, recovery, and session management.
- **Manage integrations independently.** Issue narrowly scoped API Tokens with their own permissions, expiration, and revocation.
- **Protect administrative access.** Grant the system Super Admin role to multiple eligible administrators.

Built on [Payload](https://payloadcms.com/) and [Better Auth](https://better-auth.com/). No separate authentication server or database is required.

## Requirements

| Dependency        | Required version        | Tested version |
| ----------------- | ----------------------- | -------------- |
| Node.js           | `^24.22.3 \| >=26.13.1` | 26.13.1        |
| Payload           | `>=3.94.1 <4`           | 3.94.2         |
| Next.js           | `>=16.4.5 <17`          | 16.4.6         |
| React / React DOM | `^19.3.1`               | 19.3.1         |
| Drizzle ORM       | `>=0.45.2 <0.46`        | 0.45.2         |
| PostgreSQL        | PostgreSQL only         | 16             |

Align the versions of `payload`, `@payloadcms/db-postgres`, `@payloadcms/next`, `@payloadcms/ui`, and `@payloadcms/translations`.

Native PostgreSQL `serial` and `uuid` identifiers are supported. The package is ESM; Bun is not required in production. The REST API base must be `/api`; the Admin base route is configurable. Access Suite targets one application and authorization domain. Multi-tenancy, external identity federation, public registration, and alternative database adapters are outside its scope.

## Installation

```
bun add --exact @klnap/payload-access-suite
# or
npm install --save-exact @klnap/payload-access-suite
```

Register the plugin in your existing Payload configuration:

```
import { accessSuite } from '@klnap/payload-access-suite'
import { buildConfig } from 'payload'

export default buildConfig({
  // Existing Payload configuration
  plugins: [accessSuite()],
})
```

Select your Admin user collection through `admin.user`, configure the public `serverURL`, and register Access Suite after plugins that contribute collections, globals, or reusable blocks.

Apply your Payload migrations, regenerate the import map and types, and create the first [Super Admin](#super-admin):

```
bunx payload-access-suite create-super-admin --email admin@example.com --first-name Jane --last-name Doe
# or
npx payload-access-suite create-super-admin --email admin@example.com --first-name Jane --last-name Doe
```

The command prompts for the password interactively. Sign in to Payload Admin to configure roles and invite users.

Admin components, routes, translations, and styles are registered automatically. Access Suite sets Payload’s toast position to the bottom right across the Admin Panel and public authentication screens. Configure Payload's email adapter for email-dependent workflows. No additional authentication route, provider, or stylesheet import is required.

## Configuration

Every option is optional. `accessSuite()` enables the core modules, invitations, and API Tokens; login OTP is opt-in.

| Option        | Purpose                                                       |
| ------------- | ------------------------------------------------------------- |
| `secret`      | Independent Access Suite secret                               |
| `auth`        | [Authentication](#authentication)                             |
| `session`     | [Session lifetime and freshness](#sessions)                   |
| `invitations` | [Invitation capability and expiration](#invitations)          |
| `apiTokens`   | [Machine access](#api-tokens)                                 |
| `permissions` | [Custom permission models and matrix](#roles--permissions)    |
| `admin`       | [Admin customization](#admin-customization)                   |
| `email`       | [Transactional email rendering](#transactional-emails)        |
| `rateLimit`   | [Trusted client address resolution](#security-and-deployment) |
| `onAudit`     | [Security lifecycle events](#security-and-deployment)         |

The configuration type is `AccessSuiteConfig`.

By default, Access Suite derives a separate key from Payload's original configuration secret. The source must be a non-blank string of at least 32 characters. An explicit `secret` of the same minimum length overrides derivation. Use cryptographically generated secrets and keep the effective secret stable across application instances.

A non-empty `BETTER_AUTH_SECRETS` environment variable is rejected at startup in both modes. Access Suite uses a single signing secret.

## Modules

Eight integrated modules provide a consistent experience across Payload Admin and the application server. They require no independent initialization. Invitations and API Tokens can be disabled independently. The code examples below use the initialized [Server API](#server-api).

### Authentication

A complete human sign-in and recovery flow integrated with Payload Admin.

- Email/password sign-in for active, fully provisioned users.
- Optional email login OTP after password verification.
- Trusted devices for subsequent eligible sign-ins.
- Password recovery and password setup with single-use links.
- Generic recovery acknowledgements that do not disclose account existence or delivery outcomes.
- Built-in authentication and recovery rate limits.

Enable login OTP:

```
accessSuite({
  auth: {
    emailAndPassword: { otp: true },
  },
})
```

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

Required OTP must succeed before a session is established. Trusted-device validity is limited to 14 days from enrollment; subsequent use does not extend the deadline. Trust can survive ordinary sign-out but is invalidated when the user's session generation rotates. Password verification remains required. Public registration is disabled.

Invitation acceptance and Super Admin bootstrap require passwords of at least 12 characters, including uppercase and lowercase letters, a number, and a symbol.

**Server API — `api.passwords`**

| Operation                                                   | Purpose                                                            |
| ----------------------------------------------------------- | ------------------------------------------------------------------ |
| `set({ userId, password })`                                 | Set a password through authorized server code                      |
| `change({ userId, currentPassword, newPassword, headers })` | Change a password using the current credential and request session |
| `sendReset({ userId, redirectTo? })`                        | Send a password-reset email                                        |
| `sendSet({ userId, redirectTo? })`                          | Send a password-setup email                                        |
| `requestEmail({ email, sourceAddress? })`                   | Request recovery with a generic acknowledgement                    |

`set` and `change` return `{ status: true }`; the email operations return `{ ok: true }` on success. Privileged send operations may reject on delivery failure. Keep custom recovery destinations application-controlled.

### Account

Give users their own account-management area without implementing separate profile and security screens.

- Inspect account and password status.
- Add a password to an account without a password credential.
- Change an existing password.
- Review and revoke personal sessions.

Password changes verify the existing password and request session. Adding a password to an existing account requires a fresh session. Account information is also available through `api.users`.

### Users

Manage your team through the existing Payload Admin user collection. Access Suite adds role assignments, activation state, onboarding, account information, and protected lifecycle operations while retaining your application's fields, hooks, and native access policies.

Administrators can provision accounts, invite new users, assign multiple roles, inspect credential status and sessions, and deactivate or delete users within their authority. Native user duplication and bulk deletion are disabled.

Create a user through an invitation:

```
await api.users.create({
  email: 'jane.doe@example.com',
  firstName: 'Jane',
  lastName: 'Doe',
  roleIds: [editorRoleId],
})
```

Use `skipInvite: true` for trusted direct provisioning. At least one valid role is required. Direct provisioning does not create a password credential.

For retry-safe provisioning, supply an `idempotencyKey` with `skipInvite: true`. Keys are scoped to the users collection; conflicting retries are rejected. Alternatively, supply an explicit `id` where the native Payload configuration supports caller-supplied IDs. These two options are mutually exclusive.

**Server API — `api.users`**

| Operation                                              | Result                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------ |
| `create({ email, firstName, lastName, roleIds, ... })` | `{ id, email }` or `{ email, invitationId, inviteUrl, emailSent }` |
| `setRoles({ userId, roleIds })`                        | `{ ok: true }`                                                     |
| `delete({ userId })`                                   | `{ ok: boolean }`                                                  |
| `hasPasswordLogin({ userId })`                         | `boolean`                                                          |
| `getAuthAccountInsights({ userId })`                   | `{ hasPassword, lastLoginAt }`                                     |

`lastLoginAt` is a string or `null`. Record IDs follow the native Payload identifier strategy.

### Roles & Permissions

Manage granular authorization in a visual permission matrix instead of maintaining a hard-coded role matrix in application source.

Define roles for editors, contributors, reviewers, operations staff, or any other application responsibility. Assign multiple roles to a user; their grants combine additively. Only explicit `true` grants confer entity-level permissions. Native field permissions can inherit the corresponding entity grant.

**Permission matrix**

| Resource      | Supported operations                                         |
| ------------- | ------------------------------------------------------------ |
| Collections   | Create, read, update, delete, publish, unlock, read versions |
| Globals       | Read, update, publish, read versions                         |
| Fields        | Create, read, update                                         |
| Custom models | Application-defined operations                               |

Publication requires the `publish` grant for draft-enabled resources. Updating and publishing a document requires both `update` and `publish`. On versioned resources, `readVersions` follows `read`; on auth-enabled collections, `unlock` follows `update`. Field permissions remain subordinate to the applicable entity authority.

**Field paths and Blocks**

Native field paths follow field names, named tabs and block slugs. For example, `layout.hero.links.title` addresses the title in every links row of a hero block under layout. Inline blocks and reusable block references follow the same rule, including nested blocks. Another location such as `sidebar.hero.links.title` has independent permissions. Unnamed tabs, layout wrappers and row positions add no segment. In block slugs, `%` and `.` are encoded as `%25` and `%2E`. Recursive block definitions cannot form a finite permission matrix.

Existing roles and API Tokens need no data migration. A missing native field flag inherits the resource operation unless an ancestor denies it. This also applies to newly added fields and existing grants on block containers. Reordering fields or blocks preserves paths. Review grants when adding sensitive fields, renaming or moving fields, or changing block slugs. Stored paths are not automatically rewritten.

Native access checks share role loading and merged human grants within a request. Role and membership writes invalidate that request's authorization state. Each document still runs its own native access checks. Supply a freshly authenticated user for each request. The synchronous `permissions.can` predicate evaluates only the principal you pass.

**Safe delegation**

Role editing, role assignment, invitations, and API Token grants are constrained by the acting administrator's applicable authority. Omitting a field restriction or removing a role that supplied one can restore inherited access. The server checks that resulting authority against the administrator’s grants. Super Admin requires membership in the protected system role.

Invitation and API Token list visibility follows the corresponding read grants, not the delegation ceiling. Role holder counts include all holders, even those outside the caller's visible users list. Roles must be updated individually; bulk updates are refused.

**Native access control**

Access Suite composes its grants with native Payload access policies rather than replacing them.

| Principal   | Effective access                                         |
| ----------- | -------------------------------------------------------- |
| Anonymous   | Explicit native Payload access                           |
| Human user  | Role grants AND native access                            |
| API Token   | Token grants AND native access                           |
| Super Admin | Native access, without ordinary role-matrix restrictions |

Native field restrictions and document-level `Where` conditions remain effective. Omitted host policies do not grant anonymous access. Access Suite-managed collections require an Access Suite Admin session for human principals, including the Super Admin, and exclude API Tokens.

**Custom permission models**

Extend the same matrix to application-specific views, operations, and fields that are not native Payload resources:

```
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

Collection slugs, global slugs, and custom permission model IDs must be unique across the permission catalog. Conflicting resource identifiers are rejected during configuration; no resource-type prefixes are required.

Models register grants, not routes or enforcement. Apply their predicates at your application's authorization boundaries.

**Matrix customization**

Organize collections, globals, and custom models into meaningful sections:

```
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

Built-in categories are `resources`, `access`, and `custom`. Titles can be strings or localized maps. Native resource metadata in `custom.accessSuite` and metadata on custom models override matrix resource settings property by property. Categories and ordering affect presentation only.

**Server API — `api.permissions`**

| Method                    | Purpose                                                                                            |
| ------------------------- | -------------------------------------------------------------------------------------------------- |
| `isSuperAdmin(user)`      | Checks membership in the protected system role on a trusted human principal                        |
| `canAccessAdmin(user)`    | Evaluates Admin admission for an active, provisioned human with an Access Suite session and a role |
| `can(user, requirements)` | Evaluates all required resource and field grants                                                   |

All three methods are synchronous, return `boolean`, and accept a `PermissionPrincipal`, `null`, or `undefined`.

```
const { permissions } = getAccessSuite(payload)

permissions.can(req.user, {
  settings: { read: true },
})

permissions.can(req.user, {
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

- **Entity operations:** `true` requires the specified operation. For draft-enabled resources, request both `update` and `publish` when evaluating grants for a live update.
- **Native fields:** a field list requires the applicable entity grant and authorization for every listed field. Fields inherit the entity grant unless explicitly denied at that field or an ancestor. Creating a Global array item requires the Global's `update` grant.
- **Custom model fields:** require an explicit field grant and the corresponding entity grant; they do not inherit entity permissions.
- **Invalid requirements:** empty objects or field lists, unknown resources, unsupported operations or fields, and malformed requirements return `false`, including for the Super Admin. Super Admin authority does not bypass principal eligibility or the Admin-session requirement for Access Suite-managed collections.
- **Machine principals:** only their own grants count, and ineligible resources return `false` even if an old grant remains stored.

Use a trusted principal, normally `req.user`, and plain requirements objects and arrays. Unpopulated role IDs do not supply grants. The evaluator does not authenticate, populate roles, query the database, verify freshness, execute native access callbacks, or evaluate document-level `Where` conditions. It is not a complete authorization decision. Keep native Payload access enforcement in place. Exceptions raised by the supplied principal itself are not suppressed; JavaScript Proxies are not a supported requirements input.

### Invitations

Onboard team members without sharing passwords or creating active accounts before recipients accept their invitations.

- Issue and resend invitations with assigned roles.
- Share a link directly or send a transactional email.
- Revoke pending invitations and inspect acceptance or expiration state.
- Complete onboarding through a single-use link.

Invitations expire after 24 hours by default. Resending rotates the token. Expired and revoked invitations cannot be redeemed. A rejected delivery leaves the invitation pending.

```
accessSuite({
  invitations: { expiresIn: 86400 },
})
```

Set `invitations: false` to disable the capability. Durations use seconds.

**Server API — `api.invitations`**

| Operation                                                               | Result                                              |
| ----------------------------------------------------------------------- | --------------------------------------------------- |
| `issue({ email, roleIds, reason, userId?, sendEmail?, invitationId? })` | `{ invitationId, expiresAt, inviteUrl, emailSent }` |
| `expire({ invitationId })`                                              | `{ ok: boolean }`                                   |
| `revoke({ invitationId })`                                              | `{ ok: boolean }`                                   |
| `accept({ invitationId, token, password?, request? })`                  | `InvitationAcceptanceResult`                        |
| `expireStale({ now?, limit? })`                                         | `{ scanned, expired, errors }`                      |

Use `reason: 'create'` for issuance and `reason: 'resend'` with the existing invitation ID for resending. Set `sendEmail: false` for link-only issuance. At least one role is required. Keep returned links private.

Successful acceptance returns `{ status: true, userId, generatedPassword? }`. Failures return `invalid_password` (with a message), `invalid_invite`, `invalid_token`, `credential_failed`, `provisioning_failed`, or `conflict` in the `error` field.

Acceptance rechecks expiration under the lifecycle lock and commits activation and acceptance together. Credential preparation and token cleanup have separate transaction boundaries; terminal invitation state prevents replay.

**Expiration maintenance**

Access Suite rejects expired links without a scheduler. To update stale invitation records, call `api.invitations.expireStale()` from your existing job infrastructure. The default batch size is 100; `now` defaults to the current time. Failures are reported per invitation and do not abort the remaining batch.

### Sessions

Give users visibility and control over their authenticated devices. Authorized administrators can inspect and revoke another user's sessions within their applicable permissions and delegation ceiling. Only the Super Admin can manage sessions for users without roles.

Session views display device, browser, operating system, IP address, timestamps, and the current-session indicator. They never expose the bearer credential.

```
accessSuite({
  session: {
    expiresIn: 604800,
    updateAge: 86400,
    freshAge: 86400,
  },
})
```

These are the defaults: a seven-day session lifetime, a one-day refresh interval, and a one-day freshness window. Values use seconds. Expiration and freshness must be positive, update age may be zero, and freshness cannot exceed expiration.

**Server API — `api.sessions`**

| Operation                             | Result          |
| ------------------------------------- | --------------- |
| `list({ targetUserId, headers })`     | `SessionView[]` |
| `revoke({ targetUserId, sessionId })` | `{ ok: true }`  |
| `revokeAll({ targetUserId })`         | `{ ok: true }`  |

Session IDs are opaque strings. Native Payload logout (`POST /api/<users-slug>/logout`) also ends the Access Suite session; `?allSessions=true` revokes all sessions for the authenticated user. Session revocation takes effect on subsequent authorization checks; an already authorized request may complete. When a session ends, the Admin session-ended flow clears stale state and returns to the configured login route.

### API Tokens

Give backend integrations independent, narrowly scoped machine access without sharing a human account.

Tokens have their own permissions, optional expiration, usage information, and revocation lifecycle. They use their own explicit grants, regardless of the creator’s roles. New tokens start without grants.

API Tokens are enabled by default. Set `apiTokens: false` to disable machine credentials.

Create a token in Payload Admin and use its one-time disclosed secret in server-side requests:

```
Authorization: Bearer <API_TOKEN>
```

The credential uses the `pas_` prefix followed by 43 base64url characters. Only a keyed digest is persisted. An invalid Access Suite credential is rejected; API Tokens cannot establish a human Admin session.

**Machine permissions**

Machine grants are subject to the same native-access intersection and applicable delegation ceiling as human grants. Identity management, the Auth Store, human-only operations, and Super Admin authority are excluded.

A collection or global with a custom host access callback is ineligible for new machine grants, including nested fields and referenced blocks. Unresolved reusable block references are also ineligible. If a resource becomes ineligible, its existing token grants no longer authorize access and can be removed, but cannot be newly granted. This conservative policy avoids treating arbitrary application access logic as safely delegable.

Custom permission models can support machine grants when their application-owned authorization boundaries enforce them. Do not equate the presence of `req.user` with human authority.

**Lifecycle**

| State   | Behavior                                         |
| ------- | ------------------------------------------------ |
| Active  | Can authenticate and be edited                   |
| Expired | Cannot authenticate                              |
| Revoked | Permanently invalid; revocation takes precedence |

Expiration is optional and immutable. Active tokens cannot be deleted. Update tokens individually; bulk updates are refused. Rotate an active token from its detail view. Access Suite creates a replacement with the same name, description, expiration, and grants, then revokes the old credential in one transaction. The new secret is disclosed once after commit. If creation or revocation fails, neither change is committed. Inactive tokens can be removed. Last-used updates are throttled and best effort.

Token management is provided through Payload Admin and its native collection-scoped issuance endpoint. There is no separate API Token CRUD namespace on the Server API.

### Super Admin

Access Suite initializes a protected **Super Admin** system role in Roles. It grants every valid Access Suite permission, including permissions added by future configuration. Native Payload collection, global, field, and document access policies still apply.

Use `payload-access-suite create-super-admin --email admin@example.com --first-name Jane --last-name Doe` for initial setup. Enter the password in the hidden prompt. Use `--data-file <path>` for required application-owned profile fields and `--config <path>` to locate the host configuration. The command without `--email` only ensures the system role exists.

Trusted application code can call `bootstrapSuperAdmin(payload, { email, password, firstName, lastName, data? })`, which returns `{ roleId, userId, credentialReused }`. Set `PAS_BOOTSTRAP=1` during controlled setup in production. Normal production startup requires an active Super Admin.

Grant Super Admin on an existing active user through the Roles field or the trusted `api.users.setRoles` operation. Keep the IDs of any ordinary roles the user should retain. Every Super Admin has the same authority. Only an authenticated Super Admin can change protected membership in Admin. Access Suite refuses any operation that would remove, deactivate, or delete the last active Super Admin.

## Server API

```
import { getAccessSuite } from '@klnap/payload-access-suite'

const api = getAccessSuite(payload)
```

`getAccessSuite(payload)` synchronously returns the initialized `AccessSuiteApi` for that exact Payload instance, or throws if unavailable. It is available after awaited `getPayload()` and inside Payload's configuration-level `onInit`, not the earlier per-call startup callback.

Operations are grouped into `users`, `passwords`, `invitations`, `sessions`, and `permissions`. Each module above documents its operations.

The Server API is a trusted application interface, not an authenticated public API. The caller must establish authorization before invoking privileged operations. Native Admin and HTTP operations establish their own caller identity and enforce delegation. Server operations do not accept caller-supplied actor objects. Permission predicates are evaluations, not complete access checks.

## Admin customization

Access Suite integrates with the native Admin layout, import map, light and dark themes, and configured Admin base route. Styles are loaded automatically.

Hide the Access Hub without disabling security integration, or extend the sidebar user menu:

```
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

`accessHub` defaults to `true`. Footer items require unique IDs; `account`, `theme`, and `logout` are reserved. Optional icons are `life-buoy` and `external`. Placement accepts `start`, `end` (default), or `{ before: 'account' | 'theme' }` / `{ after: 'account' | 'theme' }`.

Links support Admin-relative paths and absolute HTTP(S) or `mailto:` URLs. Actions use native Payload component references and receive `{ id, label, icon }`. The `/client` entrypoint provides `FooterMenuItem` and `FooterIcon`. Mount persistent overlays outside the transient menu and authorize custom actions on the server.

The `/paths` entrypoint provides `ACCESS_SUITE_AUTH_ROUTES`, `ACCESS_SUITE_AUTH_API_BASE_PATH`, `accessSuiteAuthApiUrl`, `buildAccessSuiteAuthAllowlistRoutes`, `SIGN_OUT_PATH`, and `SESSION_ENDED_PATH`. Authentication is mounted at `/api/access-suite/auth/*`; other Access Suite root endpoints use `/api/access-suite/*`. API Token issuance is `POST /api/api-tokens/issue`. Native `/api/access` remains unchanged.

## Transactional emails

Four built-in templates cover invitations, login OTP, password reset, and password setup. Access Suite owns rendering; Payload owns delivery through its native email adapter.

Password sign-in works without a delivery adapter. Login OTP requires a configured adapter and a successful send operation. Invitation send failures leave invitations pending; privileged password email operations report failures, while public recovery returns a generic acknowledgement. A successful send is not proof of inbox delivery. Access Suite installs no email queue or retry scheduler.

The built-in templates show the Payload logo in light and dark mode by default. Set `email.logo` to replace it with your own images or to use hosted images for clients that block embedded PNGs.

Customize the appearance without replacing templates:

```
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
| `logo`       | Light/dark wordmarks, alt text, optional width and height; relative URLs resolve against `serverURL` |
| `locale`     | `defaultLocale` (English by default) and optional recipient resolver                                 |
| `theme`      | Colors and footer, resolved per message                                                              |
| `templates`  | Replace individual templates                                                                         |
| `enrichData` | Provide additional data to individual templates                                                      |

The theme callback receives `{ payload, serverURL, locale, appName }`. Supported colors are `primary`, `muted`, `background`, `surface`, and `primaryActionColor`; footer fields are `line`, `linkUrl`, and `linkLabel`. Built-in templates use a system font stack.

Replace templates through `email.templates` using `EmailRenderProps<K>` from `/email`:

| Registry key    | Template kind    | Message data (plus `appName`)    |
| --------------- | ---------------- | -------------------------------- |
| `invitation`    | `invitation`     | `inviteUrl`, `expiresAtIso`      |
| `loginOtp`      | `login-otp`      | `otp`, `expiresInMinutes`        |
| `resetPassword` | `reset-password` | `resetUrl`, `expiresAtIso`       |
| `setPassword`   | `set-password`   | `setPasswordUrl`, `expiresAtIso` |

Each template receives `data`, translated `copy`, `brand`, `theme`, optional `locale`, `themeMode`, and `extras`. `enrichData` callbacks use the same registry keys and receive `{ data, payload }`; their returned records become `extras`.

The `/email` entrypoint also exports `resolveEmailRenderContext`, `defaultEmailTheme`, `payloadAdminEmailThemeLight`, and the four typed copy builders: `buildInvitationEmailCopy`, `buildLoginOtpEmailCopy`, `buildResetPasswordEmailCopy`, and `buildSetPasswordEmailCopy`. Individual built-in templates and synthetic preview props have dedicated entrypoints.

## Internationalization

Access Suite ships English Admin and transactional email copy. Extend or override it through Payload's native `i18n.translations`, using `accessSuiteTranslations` from `/i18n` and the `accessSuite` namespace (`rbac`, `views`, `email`). Additional languages require corresponding translations.

Transactional email language is independent of the current Admin language. `email.locale.resolveLocale` receives `{ payload, to, userId, kind }`, where `kind` is `invite`, `otp`, `reset`, or `set-password`. It overrides `defaultLocale` and may return a string or promise. Missing copy uses the applicable host fallback language, host English overrides, and bundled English copy.

## Security and deployment

- **Authorization:** native Payload access remains in force. Trusted Local API overrides and direct database operations bypass normal enforcement; custom endpoints and independently delivered assets remain the application's responsibility.
- **Storage:** the fixed `pas` namespace reserves closed authentication collections `pas-accounts`, `pas-sessions`, `pas-verifications`, `pas-rate-limits`, and `pas-two-factors` (with OTP). Corresponding PostgreSQL tables use `pas_*`. Configuration-level collision checks cover recognized host slugs and generated table names, not arbitrary independently managed database objects. Use reviewed Payload migrations; Access Suite performs no startup DDL.
- **Credential handling:** keep tokens, session cookies, recovery and invitation links private. Changing the effective secret invalidates existing signed sessions, API Tokens, pending OTP challenges, and trusted-device state, but does not itself delete persisted records. Passwords and independent valid recovery, setup, and invitation links remain valid under their normal rules. Restoring an old key may restore retained credentials. Use explicit lifecycle revocation for incident response and isolate database clones.
- **Rate limits:** password recovery applies a five-per-hour mailbox limit and an optional 20-per-hour source limit. Configure `rateLimit.sourceAddress` in production using a trusted proxy address; invitation validation also uses this resolver for per-client limits. Without a trusted source result, source-based limits are skipped, but mailbox and shared limits still apply. `rateLimit.clientIpHeader` identifies the host-overwritten address header for authentication-engine IP limits. Use `lastForwardedHop(headers)` only where the proxy guarantees the final forwarded address. Apply edge rate limits to `POST /api/access-suite/invitations/validate` and `POST /api/access-suite/users/request-password-email`.
- **Request security:** requests carrying cookies and an `Origin` outside Payload's configured `csrf` allowlist cannot authenticate through the Access Suite session strategy. For cross-origin frontends, configure both `csrf` and `cors` with the allowed origins. The Better Auth mount retains its own origin checks. Access Suite's JSON-parsed endpoints accept `application/json` and `application/*+json`, including media-type parameters; unsupported media types return `415`, and oversized bodies are rejected with `413` (64 KiB limit).
- **Deployment:** keep the effective secret, public URL, configuration, and database consistent across instances. Use HTTPS and transaction-capable PostgreSQL connections that support advisory locks. Configure bounded connection acquisition (`connectionTimeoutMillis` in the PostgreSQL pool) and appropriate database `lock_timeout` and `statement_timeout` values to limit resource exhaustion under contention. Disable the bootstrap gate after provisioning.

**Audit events**

`onAudit` receives typed security lifecycle events:

| Event                      | Additional fields            |
| -------------------------- | ---------------------------- |
| `password_reset_requested` | `userId`, `actor`, `channel` |
| `set_password_requested`   | `userId`, `actor`, `channel` |
| `set_password_completed`   | `userId`, `actor: null`      |
| `ba-api-error`             | `message`                    |

Channels are `self_service`, `admin`, and `server`. Actor attribution is established by Access Suite and may be absent where supported. Keep the callback non-throwing and treat diagnostic messages as potentially sensitive. Audit delivery is not a transactional persistence guarantee. The application owns audit storage and retention.

See [SECURITY.md](./SECURITY.md) for reporting and incident procedures.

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

The executable is `payload-access-suite`. Internal distribution paths and services are not public integration contracts.

## Playground

Explore the populated [local playground](./example/payload/README.md) with a protected Super Admin, users, roles, granular permissions, invitations, API Tokens, sessions, and sample content. The demo uses synthetic data, PostgreSQL, Mailpit, and login OTP.

[Users](https://github.com/klnap/payload-access-suite/blob/main/.github/assets/users.png) · [Permission Matrix](https://github.com/klnap/payload-access-suite/blob/main/.github/assets/permissions.png)

## License

[MIT](./LICENSE).
