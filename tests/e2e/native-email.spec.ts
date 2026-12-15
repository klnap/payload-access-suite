import { expect, test } from '@playwright/test'
import {
  messageIds,
  messageLink,
  newMessage,
  nextLoginOtp,
  rejectSmtpRecipients,
  waitForMessage,
} from '../fixtures/admin-host/mailpit.mjs'
import { accessSuiteE2eBaseUrl, accessSuiteFixtures } from './fixtures'
import { loginWithOtp, resetFixtureRateLimits } from './helpers/login'

test('native SMTP delivery and failure preserve authentication and invitation state', async ({
  browser,
  page,
}) => {
  test.setTimeout(60_000)
  test.skip(!process.env.PAS_TEST_MAILPIT_URL, 'Requires the isolated SMTP fixture')
  await loginWithOtp(page, accessSuiteFixtures.superAdmin)
  const origin = accessSuiteE2eBaseUrl
  const headers = { origin }
  const route = (path: string) => `${origin}/api${path}`
  const otp = '/access-suite/auth/email-and-password/login-otp'
  const setupEmail = 'e2e-setup@example.test'
  const inviteEmail = 'smtp-recovery@example.test'
  const role = await page.request.post(route('/roles'), {
    headers,
    data: {
      name: 'SMTP recovery role',
      permissions: { collections: {}, globals: {}, register: {} },
    },
  })
  expect(role.ok()).toBe(true)
  const roleId = (await role.json()).doc.id
  const users = await page.request.get(route('/users?limit=100'))
  const setupId = (await users.json()).docs.find(
    (u: { email: string }) => u.email === setupEmail
  ).id
  const adminEmail = () =>
    page.request.post(route('/access-suite/users/send-password-reset'), {
      headers,
      data: { userId: setupId },
    })
  const guest = await browser.newContext()
  try {
    let invitationId: string
    const before = await messageIds()
    await rejectSmtpRecipients(true)
    try {
      const invite = await page.request.post(route('/access-suite/invitations/invite'), {
        headers,
        data: { email: inviteEmail, firstName: 'SMTP', lastName: 'Recovery', roleIds: [roleId] },
      })
      expect(invite.status()).toBe(200)
      const pending = await invite.json()
      expect(pending.emailSent).toBe(false)
      expect(Object.hasOwn(pending, 'inviteUrl')).toBe(false)
      invitationId = pending.invitationId
      const record = await page.request.get(route(`/invitations/${invitationId}`))
      expect((await record.json()).status).toBe('pending')
      expect(await newMessage(inviteEmail, before)).toBeFalsy()
      const denied = await adminEmail()
      expect(denied.status()).toBe(400)
      expect((await denied.json()).error).toMatch(/email delivery failed/)
      const requestEmail = (email: string) =>
        guest.request.post(route('/access-suite/users/request-password-email'), {
          headers,
          data: { email },
        })
      const known = await requestEmail(setupEmail)
      const unknown = await requestEmail('unknown-smtp@example.test')
      expect(known.status()).toBe(200)
      expect(await known.json()).toEqual(await unknown.json())
      await resetFixtureRateLimits()
      const signIn = await guest.request.post(
        route('/access-suite/auth/email-and-password/sign-in'),
        {
          headers,
          data: accessSuiteFixtures.writer,
        }
      )
      expect(signIn.status()).toBe(200)
      const send = await guest.request.post(route(`${otp}/send`), { headers, data: {} })
      expect(send.status()).toBe(503)
      expect((await guest.request.get(route('/access-suite/auth/get-session'))).status()).toBe(200)
      expect(
        await (await guest.request.get(route('/access-suite/auth/get-session'))).json()
      ).toBeNull()
    } finally {
      await rejectSmtpRecipients(false)
    }

    const resend = await page.request.post(route('/access-suite/invitations/resend'), {
      headers,
      data: { invitationId },
    })
    expect(resend.status()).toBe(200)
    expect((await resend.json()).emailSent).toBe(true)
    const invitation = await waitForMessage(inviteEmail, before, /invit/i)
    expect(Boolean(messageLink(invitation, '/invite/accept').searchParams.get('token'))).toBe(true)

    const beforeSetup = await messageIds()
    const setup = await adminEmail()
    expect(setup.status()).toBe(200)
    expect((await setup.json()).kind).toBe('set')
    const mail = await waitForMessage(setupEmail, beforeSetup, /password/i)
    const view = await guest.newPage()
    await view.goto(messageLink(mail, '/set-password').href)
    await view.locator('#field-reset-password').fill('Setup-E2E-9x!Qualified')
    await view.locator('#field-reset-confirm').fill('Setup-E2E-9x!Qualified')
    await view.getByRole('button', { name: 'Set password', exact: true }).click()
    await expect(view.locator('.payload-toast-item.toast-success')).toContainText(
      'Password updated'
    )
    const setupLogin = await browser.newContext()
    try {
      await resetFixtureRateLimits()
      const beforeOtp = await messageIds()
      const signIn = await setupLogin.request.post(
        route('/access-suite/auth/email-and-password/sign-in'),
        {
          headers,
          data: { email: setupEmail, password: 'Setup-E2E-9x!Qualified' },
        }
      )
      expect(signIn.status()).toBe(200)
      expect((await signIn.json()).twoFactorRedirect).toBe(true)
      expect(
        (await setupLogin.request.post(route(`${otp}/send`), { headers, data: {} })).status()
      ).toBe(200)
      const code = await nextLoginOtp(setupEmail, beforeOtp)
      const verified = await setupLogin.request.post(route(`${otp}/verify`), {
        headers,
        data: { code },
      })
      expect(verified.status()).toBe(200)
      const session = await setupLogin.request.get(route('/access-suite/auth/get-session'))
      expect((await session.json()).user.email).toBe(setupEmail)
    } finally {
      await setupLogin.close()
    }
  } finally {
    await guest.close()
  }
})
