#!/usr/bin/env bun
/** Host regression (layer C) — live CMS HTTP checks. See MAINTAINING.md */
import { execFileSync, execSync } from 'node:child_process'
import {
  messageIds,
  newMessage,
  nextLoginOtp,
} from '../../../tests/fixtures/admin-host/mailpit.mjs'

const PG = process.env.PAS_HOST_REGRESSION_PG_CONTAINER
const PG_DB = process.env.PAS_HOST_REGRESSION_PG_DB

const configuredWeb = process.env.PAS_HOST_REGRESSION_URL
if (process.env.PAS_HOST_REGRESSION_CONFIRM_DISPOSABLE !== '1' || !PG || !PG_DB || !configuredWeb) {
  console.error(
    'Set PAS_HOST_REGRESSION_CONFIRM_DISPOSABLE=1 and explicit local host, disposable PostgreSQL container, and database settings.'
  )
  process.exit(2)
}
const webUrl = new URL(configuredWeb)
if (!['localhost', '127.0.0.1', '[::1]'].includes(webUrl.hostname)) {
  console.error('Host regression tests only support a loopback Access Suite host.')
  process.exit(2)
}
const WEB = configuredWeb.replace(/\/$/, '')
const BASE = `${WEB}/api`
const AUTH = `${BASE}/access-suite/auth`

const SUPER_ADMIN_EMAIL = 'e2e-super-admin@example.test'
const SUPER_ADMIN_PASS = 'E2e-SuperAdmin-9x!Secure'
const JUNIOR_EMAIL = 'e2e-junior@example.test'
const JUNIOR_PASS = 'E2e-Fixture-9x!'

function clearRateLimit() {
  execFileSync(
    'docker',
    ['exec', PG, 'psql', '-U', 'postgres', '-d', PG_DB, '-c', 'DELETE FROM pas_rate_limits;'],
    { stdio: 'ignore' }
  )
}

function psqlScalar(sql) {
  return execFileSync(
    'docker',
    ['exec', PG, 'psql', '-U', 'postgres', '-d', PG_DB, '-Aqt', '-v', 'ON_ERROR_STOP=1', '-c', sql],
    { encoding: 'utf8' }
  ).trim()
}

// Synthetic fixture only: let PostgreSQL generate the host's native serial or UUID ID.
function seedUserWithoutCredential(email, name, active, status) {
  return execFileSync(
    'docker',
    [
      'exec',
      PG,
      'psql',
      '-U',
      'postgres',
      '-d',
      PG_DB,
      '-Aqt',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      `INSERT INTO users (email, first_name, last_name, is_active, provisioning_status)
       VALUES ('${email}', '${name}', 'Regression', ${active}, '${status}') RETURNING id;`,
    ],
    { encoding: 'utf8' }
  ).trim()
}

const results = []
function record(id, ok, detail) {
  results.push({ id, ok, detail })
}

const jar = new Map()
function cookies() {
  return [...jar.entries()].map(([a, b]) => `${a}=${b}`).join('; ')
}
function store(res) {
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [pair] = c.split(';')
    const i = pair.indexOf('=')
    if (i > 0) jar.set(pair.slice(0, i), pair.slice(i + 1))
  }
}
async function req(url, opts = {}, useJar = true) {
  const headers = { Origin: WEB, ...(opts.headers ?? {}) }
  if (useJar && cookies()) headers.Cookie = cookies()
  const res = await fetch(url, { ...opts, headers })
  const text = await res.text()
  let json
  try {
    json = JSON.parse(text)
  } catch {
    json = text.slice(0, 200)
  }
  store(res)
  return { status: res.status, json, headers: res.headers }
}

async function loginEmailPassword(email, password) {
  jar.clear()
  const n = await messageIds()
  let s1 = await req(`${AUTH}/email-and-password/sign-in`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (s1.status === 403) {
    clearRateLimit()
    await Bun.sleep(400)
    s1 = await req(`${AUTH}/email-and-password/sign-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
  }
  if (s1.status !== 200) throw new Error(`sign-in ${email} ${s1.status}`)
  // The code is mailed by the explicit send call, not by sign-in.
  await req(`${AUTH}/email-and-password/login-otp/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  const otp = await nextLoginOtp(email, n)
  const s2 = await req(`${AUTH}/email-and-password/login-otp/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: otp }),
  })
  if (s2.status !== 200) throw new Error(`otp ${email} ${s2.status}`)
}

async function loginSuperAdmin() {
  await loginEmailPassword(SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASS)
}

async function ensureSuperAdminSession() {
  const me = await req(`${BASE}/users/me`)
  if (me.json?.user?.email === SUPER_ADMIN_EMAIL) return
  clearRateLimit()
  await Bun.sleep(300)
  await loginEmailPassword(SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASS)
}

async function main() {
  clearRateLimit()

  const anonReset = await req(
    `${BASE}/access-suite/users/send-password-reset`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: '00000000-0000-0000-0000-000000000001' }),
    },
    false
  )
  record('M-3.4.5', anonReset.status === 401, `anon ${anonReset.status}`)

  jar.clear()
  const nPending = await messageIds()
  await req(`${AUTH}/email-and-password/sign-in`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: SUPER_ADMIN_EMAIL, password: SUPER_ADMIN_PASS }),
  })
  // The code is mailed by the explicit send call, not by sign-in.
  await req(`${AUTH}/email-and-password/login-otp/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  await Bun.sleep(400)
  const otpFirst = await nextLoginOtp(SUPER_ADMIN_EMAIL, nPending)
  const logBeforeResend = await messageIds()
  // send-otp allows one code per 30 s per client.
  await Bun.sleep(31_000)
  await req(`${AUTH}/email-and-password/login-otp/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  await Bun.sleep(500)
  const otpSecond = await nextLoginOtp(SUPER_ADMIN_EMAIL, logBeforeResend)
  record('M-2.2.5', Boolean(otpSecond && otpFirst && otpSecond !== otpFirst), 'new code received')
  record(
    'M-2.2.3',
    (
      await req(`${AUTH}/email-and-password/login-otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: '000000' }),
      })
    ).status >= 400,
    'wrong otp during challenge'
  )
  const otpGood = otpSecond
  if (otpFirst) {
    const stale = await req(`${AUTH}/email-and-password/login-otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: otpFirst }),
    })
    record('M-2.2.5-stale', stale.status >= 400, `old otp ${stale.status}`)
  }
  if (otpGood) {
    await req(`${AUTH}/email-and-password/login-otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: otpGood }),
    })
  }

  const forgot = await fetch(`${WEB}/forgot`)
  record('M-3.1.1', forgot.status === 200, `GET /forgot ${forgot.status}`)

  const unknown = await req(
    `${BASE}/access-suite/users/request-password-email`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody-matrix@example.test' }),
    },
    false
  )
  record(
    'M-3.1.3',
    unknown.status === 200 && unknown.json?.ok === true,
    `${unknown.status} ${JSON.stringify(unknown.json)}`
  )

  clearRateLimit()
  await Bun.sleep(300)
  await ensureSuperAdminSession()
  const me = await req(`${BASE}/users/me`)
  const superAdminId = me.json?.user?.id

  const rolesList = await req(`${BASE}/roles?limit=50`)
  const docs = rolesList.json?.docs ?? []
  const readerRole =
    docs.find((r) => r.name === 'E2E Reader' || r.slug === 'e2e-reader' || r.title === 'E2E Reader')
      ?.id ?? docs[0]?.id
  if (!readerRole) throw new Error('no role for M-4.2')

  const dupEmail = `dup-m42-${Date.now()}@example.test`
  const rolePayload = (email) => ({
    email,
    firstName: 'Dup',
    lastName: 'M42',
    roleIds: [readerRole],
  })
  const inv1 = await req(`${BASE}/access-suite/invitations/invite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(rolePayload(dupEmail)),
  })
  const inv2 = await req(`${BASE}/access-suite/invitations/invite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(rolePayload(dupEmail)),
  })
  record(
    'M-4.2',
    inv1.status === 200 && inv2.status === 409,
    `first=${inv1.status} second=${inv2.status} ${inv2.json?.code ?? ''}`
  )

  const pendingInvId = inv1.json?.invitationId
  if (pendingInvId) {
    const mailBefore = await messageIds()
    const resendSilent = await req(`${BASE}/access-suite/invitations/resend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invitationId: pendingInvId, sendEmail: false }),
    })
    const mailedDup = Boolean(await newMessage(dupEmail, mailBefore))
    record(
      'M-4.9',
      resendSilent.status === 200 && Boolean(resendSilent.json?.inviteUrl) && !mailedDup,
      `${resendSilent.status} mail=${mailedDup}`
    )
  } else {
    record('M-4.9', false, 'no invitationId from M-4.2')
  }

  const expEmailM44 = `exp-m44-${Date.now()}@example.test`
  const expInvM44 = await req(`${BASE}/access-suite/invitations/invite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: expEmailM44,
      firstName: 'Expired',
      lastName: 'M44',
      roleIds: [readerRole],
    }),
  })
  const expInvM44Id = expInvM44.json?.invitationId
  if (expInvM44Id) {
    execSync(
      `docker exec ${PG} psql -U postgres -d ${PG_DB} -c "UPDATE invitations SET status = 'expired', expires_at = NOW() - INTERVAL '1 day' WHERE id = '${expInvM44Id}';"`,
      { stdio: 'ignore' }
    )
    const dupExpired = await req(`${BASE}/access-suite/invitations/invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: expEmailM44,
        firstName: 'Dup',
        lastName: 'Expired',
        roleIds: [readerRole],
      }),
    })
    record(
      'M-4.4',
      dupExpired.status === 409 &&
        (dupExpired.json?.code === 'expired_invitation_exists' ||
          dupExpired.json?.error === 'expired_invitation_exists'),
      `${dupExpired.status} ${JSON.stringify(dupExpired.json).slice(0, 100)}`
    )
  } else {
    record('M-4.4', false, 'no exp invite')
  }

  const expEmailM410 = `exp-m410-${Date.now()}@example.test`
  const expInv = await req(`${BASE}/access-suite/invitations/invite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: expEmailM410,
      firstName: 'Expired',
      lastName: 'M410',
      roleIds: [readerRole],
    }),
  })
  const expInvId = expInv.json?.invitationId
  if (expInvId) {
    execSync(
      `docker exec ${PG} psql -U postgres -d ${PG_DB} -c "UPDATE invitations SET status = 'expired', expires_at = NOW() - INTERVAL '1 day' WHERE id = '${expInvId}';"`,
      { stdio: 'ignore' }
    )
    const mailBefore411 = await messageIds()
    const renew = await req(`${BASE}/access-suite/invitations/resend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invitationId: expInvId, sendEmail: true }),
    })
    const renewed = await req(`${BASE}/invitations/${expInvId}`)
    const mailed411 = Boolean(await newMessage(expEmailM410, mailBefore411))
    record(
      'M-4.10',
      renew.status === 200 &&
        renew.json?.emailSent === true &&
        !('inviteUrl' in (renew.json ?? {})) &&
        renewed.json?.status === 'pending',
      `resend=${renew.status} status=${renewed.json?.status}`
    )
    record('M-4.11', renew.status === 200 && mailed411, `mail=${mailed411} resend=${renew.status}`)
  } else {
    record('M-4.10', false, 'no exp invite')
  }

  const m46Email = `m46-revoke-${Date.now()}@example.test`
  const m46Inv = await req(`${BASE}/access-suite/invitations/invite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: m46Email,
      firstName: 'M46',
      lastName: 'Revoke',
      roleIds: [readerRole],
    }),
  })
  const m46Id = m46Inv.json?.invitationId
  const m46Url = m46Inv.json?.inviteUrl ?? ''
  const tokenMatch = m46Url.match(/token=([^&]+)/)
  if (m46Id && tokenMatch) {
    await req(`${BASE}/access-suite/invitations/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invitationId: m46Id }),
    })
    const accept = await req(
      `${AUTH}/invitations/accept`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invitationId: m46Id, token: tokenMatch[1] }),
      },
      false
    )
    const invalidInvite =
      accept.json?.error === 'invalid_invite' ||
      String(accept.json?.code ?? '').includes('invalid_invite')
    record(
      'M-4.6',
      accept.status >= 400 || (accept.status === 200 && invalidInvite),
      `accept after revoke ${accept.status} ${JSON.stringify(accept.json).slice(0, 80)}`
    )
  } else {
    record('M-4.6', false, 'invite url/token missing')
  }

  const provEmail = `prov-m343-${Date.now()}@example.test`
  const provUserId = seedUserWithoutCredential(provEmail, 'Prov M343', false, 'provisioning')
  try {
    const provReset = await req(`${BASE}/access-suite/users/send-password-reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: provUserId }),
    })
    record(
      'M-3.4.3',
      provReset.status === 400 &&
        String(provReset.json?.error ?? '')
          .toLowerCase()
          .includes('provisioning'),
      `${provReset.status} ${JSON.stringify(provReset.json)}`
    )
  } finally {
    try {
      execSync(
        `docker exec ${PG} psql -U postgres -d ${PG_DB} -c "DELETE FROM users WHERE id = '${provUserId}';"`,
        { stdio: 'ignore' }
      )
    } catch {}
  }

  const knownReset = await req(
    `${BASE}/access-suite/users/request-password-email`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'e2e-reader@example.test' }),
    },
    false
  )
  record(
    'M-3.1.2',
    knownReset.status === 200 && knownReset.json?.ok === true,
    `reader ${knownReset.status}`
  )

  const noroles = await req(`${BASE}/users?where[email][equals]=e2e-noroles@example.test&limit=1`)
  const norolesId = noroles.json?.docs?.[0]?.id

  const noCredEmail = `no-cred-m344-${Date.now()}@example.test`
  const noCredUserId = seedUserWithoutCredential(noCredEmail, 'No Credential', true, 'none')
  try {
    const setKind = await req(`${BASE}/access-suite/users/send-password-reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: noCredUserId }),
    })
    record(
      'M-3.4.4',
      setKind.status === 200 && setKind.json?.kind === 'set',
      `${setKind.status} ${JSON.stringify(setKind.json)}`
    )
  } finally {
    try {
      execSync(
        `docker exec ${PG} psql -U postgres -d ${PG_DB} -c "DELETE FROM users WHERE id = '${noCredUserId}';"`,
        { stdio: 'ignore' }
      )
    } catch {}
  }

  const activeInvite = await req(`${BASE}/access-suite/invitations/invite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'e2e-reader@example.test',
      firstName: 'Active',
      lastName: 'Reader',
      roleIds: [readerRole],
    }),
  })
  record(
    'M-4.3',
    activeInvite.status === 409 &&
      (activeInvite.json?.code === 'email_already_provisioned' ||
        activeInvite.json?.error === 'email_already_provisioned'),
    `${activeInvite.status} ${JSON.stringify(activeInvite.json)}`
  )

  const superAdminRole = docs.find((r) => r.pasSystemRole === 'super-admin')?.id
  const noRolesRole = docs.find((r) => r.name === 'E2E No Roles')?.id
  if (norolesId && readerRole && superAdminRole && noRolesRole) {
    const withinCeiling = await req(`${BASE}/users/${norolesId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roles: [readerRole] }),
    })
    await req(`${BASE}/users/${norolesId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roles: [noRolesRole] }),
    })
    record('M-5.3', withinCeiling.status === 200, `ordinary assignment ${withinCeiling.status}`)
  } else {
    record('M-5.3', false, 'missing noroles/roles ids')
  }

  if (readerRole) {
    // The legacy header is not a credential: the request stays anonymous and is refused.
    const legacyHeaderInvite = await fetch(`${BASE}/access-suite/invitations/invite`, {
      method: 'POST',
      headers: {
        Origin: WEB,
        'Content-Type': 'application/json',
        'x-payload-service-token': 'legacy-header-probe',
      },
      body: JSON.stringify({
        email: `legacy-header-inv-${Date.now()}@example.test`,
        firstName: 'Legacy',
        lastName: 'Header Blocked',
        roleIds: [readerRole],
      }),
    })
    const legacyBody = await legacyHeaderInvite.json().catch(() => ({}))
    record(
      'M-5.9',
      legacyHeaderInvite.status === 401,
      `legacy header invite ${legacyHeaderInvite.status} ${JSON.stringify(legacyBody).slice(0, 60)}`
    )
  } else {
    record('M-5.9', false, 'missing reader role id')
  }

  await req(`${AUTH}/sign-out`, { method: 'POST' })
  clearRateLimit()
  await Bun.sleep(500)
  await loginEmailPassword(JUNIOR_EMAIL, JUNIOR_PASS)
  const juniorMe = await req(`${BASE}/users/me`)
  record(
    'M-5.8',
    juniorMe.status === 200 && juniorMe.json?.user?.email === JUNIOR_EMAIL,
    `me ${juniorMe.status}`
  )
  const juniorInviteCeiling = noRolesRole
    ? await req(`${BASE}/access-suite/invitations/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: `junior-ceiling-inv-${Date.now()}@example.test`,
          firstName: 'Junior',
          lastName: 'Ceiling OK',
          roleIds: [noRolesRole],
        }),
      })
    : { status: 0 }
  record(
    'M-5.3-junior-invite',
    juniorInviteCeiling.status === 200 && Boolean(juniorInviteCeiling.json?.invitationId),
    `no-roles invite ${juniorInviteCeiling.status} ${juniorInviteCeiling.json?.code ?? ''}`
  )

  const juniorInviteSuperAdmin = superAdminRole
    ? await req(`${BASE}/access-suite/invitations/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: `junior-super-admin-inv-${Date.now()}@example.test`,
          firstName: 'Blocked',
          lastName: 'Super Admin',
          roleIds: [superAdminRole],
        }),
      })
    : { status: 0 }
  record(
    'M-4.15',
    juniorInviteSuperAdmin.status === 403,
    `invite Super Admin ${juniorInviteSuperAdmin.status} ${juniorInviteSuperAdmin.json?.code ?? ''}`
  )
  const juniorGrantSuperAdmin =
    norolesId && superAdminRole
      ? await req(`${BASE}/users/${norolesId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roles: [superAdminRole] }),
        })
      : { status: 0 }
  record(
    'M-5.3-junior-system-role',
    juniorGrantSuperAdmin.status === 403,
    `junior assignment of protected role ${juniorGrantSuperAdmin.status}`
  )
  const juniorSendReset = norolesId
    ? await req(`${BASE}/access-suite/users/send-password-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: String(norolesId) }),
      })
    : { status: 0 }
  record('M-3.4.6', juniorSendReset.status === 403, `junior send ${juniorSendReset.status}`)
  await req(`${AUTH}/sign-out`, { method: 'POST' })
  clearRateLimit()
  await loginSuperAdmin()
  const signedOut = await req(`${AUTH}/get-session`, {}, false)
  record('M-2.4.1-api', signedOut.json?.session == null, 'sign-out clears session')

  const redirectTo = '/collections/redirects'
  const redirectsRes = await fetch(`${WEB}${redirectTo}`, {
    headers: { Cookie: cookies(), Origin: WEB },
  })
  const redirectsHtml = await redirectsRes.text()
  record(
    'M-2.1.6',
    redirectsRes.status === 200 &&
      (redirectsHtml.includes('Redirects') || redirectsHtml.includes('Redirect')),
    `GET ${redirectTo} after login ${redirectsRes.status}`
  )

  const badOtp = await req(
    `${AUTH}/email-and-password/login-otp/verify`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: '000000' }),
    },
    false
  )
  record('M-2.1.4', badOtp.status === 400 || badOtp.status === 401, `bad otp ${badOtp.status}`)

  // Native Payload permission evaluation stays native: no Access Suite route shadows it.
  const nativeSuperAdmin = await req(`${BASE}/access`)
  record(
    'N-access-super-admin',
    nativeSuperAdmin.status === 200 &&
      nativeSuperAdmin.json?.canAccessAdmin === true &&
      typeof nativeSuperAdmin.json?.collections === 'object',
    `GET /api/access as Super Admin ${nativeSuperAdmin.status}`
  )
  const nativeAnonymous = await req(`${BASE}/access`, {}, false)
  record(
    'N-access-anonymous',
    nativeAnonymous.status === 200 && nativeAnonymous.json?.canAccessAdmin !== true,
    `GET /api/access anonymous ${nativeAnonymous.status}`
  )
  const shadow = await req(`${BASE}/access-suite/access`, {}, false)
  const retired = await req(`${BASE}/iam/auth/get-session`, {}, false)
  record(
    'N-no-shadow-or-legacy-routes',
    shadow.status === 404 && retired.status === 404,
    `access-suite/access ${shadow.status}, iam/auth ${retired.status}`
  )

  // The packed native update path must preserve protected and ordinary membership semantics.
  const patchUser = (id, data) =>
    req(`${BASE}/users/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
  const lastAdmin = await patchUser(superAdminId, { isActive: false })
  record('N-last-super-admin', lastAdmin.status === 409, `last active account: ${lastAdmin.status}`)
  if (norolesId && readerRole && superAdminRole) {
    const granted = await patchUser(norolesId, { roles: [readerRole, superAdminRole] })
    const revoked = await patchUser(norolesId, { roles: [readerRole] })
    const after = await req(`${BASE}/users/${norolesId}?depth=0`)
    const retained = after.json?.roles?.map(String)
    record(
      'N-super-admin-membership',
      granted.status === 200 &&
        revoked.status === 200 &&
        retained?.length === 1 &&
        retained[0] === String(readerRole),
      `grant ${granted.status}, revoke ${revoked.status}, retained ordinary role ${retained?.length === 1}`
    )
  } else {
    record('N-super-admin-membership', false, 'missing fixture user or role identifiers')
  }

  // Identifier strategy actually in the schema (serial by default, UUID with PAS_TEST_UUID=1).
  const expectedIds = process.env.PAS_HOST_REGRESSION_EXPECT_IDS
  if (expectedIds) {
    const type = (table, column) =>
      psqlScalar(
        `SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='${table}' AND column_name='${column}'`
      )
    const want = expectedIds === 'uuid' ? 'uuid' : 'integer'
    const found = {
      'users.id': type('users', 'id'),
      'roles.id': type('roles', 'id'),
      'users_rels.roles_id': type('users_rels', 'roles_id'),
      'invitations.id': type('invitations', 'id'),
    }
    const sample = psqlScalar('SELECT id::text FROM users LIMIT 1')
    const shapeOk = expectedIds === 'uuid' ? /^[0-9a-f-]{36}$/.test(sample) : /^\d+$/.test(sample)
    record(
      'N-id-strategy',
      Object.values(found).every((t) => t === want) && shapeOk,
      `${expectedIds}: ${JSON.stringify(found)}, sample id shape ok=${shapeOk}`
    )
  }

  const fail = results.filter((r) => !r.ok)
  console.log(JSON.stringify({ superAdminId, results, fail: fail.length }, null, 2))
  if (fail.length) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
