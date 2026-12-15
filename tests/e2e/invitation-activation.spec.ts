import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import pg from 'pg'
import { messageIds, messageLink, waitForMessage } from '../fixtures/admin-host/mailpit.mjs'
import { accessSuiteE2eBaseUrl, accessSuiteFixtures } from './fixtures'
import { loginWithOtp } from './helpers/login'

const { Pool } = pg

test('invitation activation completes in-browser and survives refresh without retaining its token', async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000)
  test.skip(!process.env.DATABASE_URL, 'DATABASE_URL is required for invitation persistence checks')
  const pool = new Pool({ connectionString: process.env.DATABASE_URL })
  const roleName = `Invitation E2E ${randomUUID()}`
  const invitedEmail = `invite-${randomUUID()}@example.test`

  try {
    await loginWithOtp(page, accessSuiteFixtures.superAdmin)
    await page.goto(`${accessSuiteE2eBaseUrl}/collections/invitations`)
    const inviteDrawerTrigger = page.getByRole('button', { name: 'Invite user', exact: true })
    await inviteDrawerTrigger.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('combobox', { name: /^Role\b/ })).toBeVisible()
    await expect(page.locator('.access-invite-drawer .drawer__header')).toHaveCSS(
      'flex-direction',
      'column-reverse'
    )
    await page.keyboard.press('Escape')
    await expect(inviteDrawerTrigger).toBeFocused()

    const roleResult = await page.evaluate(async (name) => {
      const response = await fetch('/api/roles', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name,
          permissions: { collections: { users: { read: true } }, globals: {}, register: {} },
        }),
      })
      return { status: response.status, body: await response.json().catch(() => null) }
    }, roleName)
    expect([200, 201]).toContain(roleResult.status)
    const role = roleResult.body?.doc ?? roleResult.body
    expect(role?.id).toBeTruthy()

    const beforeInvite = await messageIds()
    const inviteResult = await page.evaluate(
      async ({ email, roleId }) => {
        const response = await fetch('/api/access-suite/invitations/invite', {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            email,
            firstName: 'Invitation',
            lastName: 'E2E',
            roleIds: [String(roleId)],
          }),
        })
        return {
          status: response.status,
          headers: { 'cache-control': response.headers.get('cache-control') },
          body: await response.json().catch(() => null),
        }
      },
      { email: invitedEmail, roleId: role.id }
    )
    expect(inviteResult.status).toBe(200)
    expect(inviteResult.headers['cache-control']).toBe('no-store')
    const invitationId = inviteResult.body?.invitationId as string
    expect(inviteResult.body?.emailSent).toBe(true)
    const mail = await waitForMessage(invitedEmail, beforeInvite, /invit/i)
    const inviteUrl = messageLink(mail, '/invite/accept').href
    expect(invitationId).toBeTruthy()
    expect(inviteUrl).toBeTruthy()
    const inviteLink = new URL(inviteUrl)
    const token = inviteLink.searchParams.get('token')
    expect(token).toBeTruthy()
    expect(inviteLink.hash).toBe('')
    expect([...inviteLink.searchParams.keys()]).toEqual(['token'])

    let acceptRequestedOnOpen = false
    let validateRequestedOnOpen = false
    page.on('request', (request) => {
      if (
        request.method() === 'POST' &&
        request.url().includes('/api/access-suite/invitations/validate')
      ) {
        validateRequestedOnOpen = true
        expect(request.url()).not.toContain(token!)
        expect(request.postDataJSON()).toEqual({ token })
      }
      if (
        request.method() === 'POST' &&
        request.url().includes('/api/access-suite/auth/invitations/accept')
      ) {
        acceptRequestedOnOpen = true
      }
    })
    let unblockValidation = () => {}
    const validationGate = new Promise<void>((resolve) => {
      unblockValidation = resolve
    })
    let validationAttempt = 0
    await page.route('**/api/access-suite/invitations/validate', async (route) => {
      validationAttempt += 1
      if (validationAttempt === 1) {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Temporary failure' }),
        })
        return
      }
      await validationGate
      await route.continue()
    })
    const failedValidation = page.waitForResponse(
      (request) =>
        request.url().includes('/api/access-suite/invitations/validate') &&
        request.request().method() === 'POST'
    )
    const navigation = page.goto(inviteUrl)
    await navigation
    expect((await failedValidation).status()).toBe(503)
    await expect(
      page.getByText('Unable to check this invitation. Try again.', { exact: true })
    ).toBeVisible()
    const validationRequest = page.waitForRequest(
      (request) =>
        request.url().includes('/api/access-suite/invitations/validate') &&
        request.method() === 'POST'
    )
    const retry = page.getByRole('button', { name: 'Try again' }).click()
    await validationRequest
    await expect(page.getByText('Checking invitation…', { exact: true })).toBeVisible()
    const validationResponse = page.waitForResponse(
      (response) =>
        response.url().includes('/api/access-suite/invitations/validate') &&
        response.request().method() === 'POST'
    )
    unblockValidation()
    await retry
    expect((await validationResponse).headers()['cache-control']).toBe('no-store')
    await page.unroute('**/api/access-suite/invitations/validate')
    await expect(page).toHaveURL((url) => url.hash === '' && url.search === '')
    await expect(page.getByRole('button', { name: /activate/i })).toBeVisible()
    const beforeExplicitAccept = await pool.query('SELECT status FROM invitations WHERE id = $1', [
      invitationId,
    ])
    expect(beforeExplicitAccept.rows[0]?.status).toBe('pending')
    expect(validateRequestedOnOpen).toBe(true)
    expect(acceptRequestedOnOpen).toBe(false)

    const guestContext = await browser.newContext({
      colorScheme: 'dark',
      viewport: { width: 390, height: 844 },
    })
    try {
      const invitePage = await guestContext.newPage()
      const browserErrors: string[] = []
      invitePage.on('pageerror', (error) => browserErrors.push(error.message))

      await invitePage.goto(inviteUrl)
      await expect(invitePage.locator('meta[name="referrer"]').first()).toHaveAttribute(
        'content',
        'no-referrer'
      )
      const activateButton = invitePage.getByRole('button', { name: /activate/i })
      await expect(activateButton).toBeVisible()
      await expect(invitePage.getByText(invitedEmail, { exact: true })).toBeVisible()
      await expect(invitePage.getByRole('textbox')).toHaveCount(0)
      const mobileState = await invitePage.evaluate(() => ({
        width: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        prefersDark: window.matchMedia('(prefers-color-scheme: dark)').matches,
      }))
      expect(mobileState.width).toBe(390)
      expect(mobileState.documentWidth).toBeLessThanOrEqual(mobileState.width)
      expect(mobileState.prefersDark).toBe(true)
      const acceptResponsePromise = invitePage.waitForResponse(
        (response) =>
          response.url().includes('/api/access-suite/auth/invitations/accept') &&
          response.request().method() === 'POST'
      )
      for (let i = 0; i < 8; i++) {
        if (await activateButton.evaluate((button) => button === document.activeElement)) break
        await invitePage.keyboard.press('Tab')
      }
      expect(await activateButton.evaluate((button) => button === document.activeElement)).toBe(
        true
      )
      await invitePage.keyboard.press('Enter')
      const acceptResponse = await acceptResponsePromise
      const accepted = await acceptResponse.json()

      expect(
        acceptResponse.status(),
        `Invitation response: ${JSON.stringify({ code: accepted.code, error: accepted.error })}`
      ).toBe(200)
      expect(acceptResponse.headers()['cache-control']).toBe('no-store')
      expect(acceptResponse.headers()['referrer-policy']).toBe('no-referrer')
      expect(accepted.status).toBe(true)
      expect(typeof accepted.generatedPassword).toBe('string')
      await expect(invitePage.getByRole('button', { name: /download credentials/i })).toBeVisible()
      await expect(invitePage.getByRole('heading', { name: 'Your account is ready' })).toBeVisible()
      await expect(invitePage.locator('.payload-toast-item.toast-success')).toHaveText(
        'Invitation accepted'
      )
      const actions = invitePage.locator('.access-guest-ready-actions button')
      await expect(actions).toHaveText(['Download credentials', 'Sign in'])
      expect((await actions.first().boundingBox())?.width).toBe(
        (await actions.last().boundingBox())?.width
      )
      await expect(invitePage.getByRole('button', { name: /activate|activating/i })).toHaveCount(0)
      await expect.poll(() => new URL(invitePage.url()).search).toBe('')
      expect(new URL(invitePage.url()).hash).toBe('')

      const sessionCookies = (await guestContext.cookies()).filter((cookie) =>
        /session/i.test(cookie.name)
      )
      expect(sessionCookies).toEqual([])
      expect(
        await invitePage.evaluate(
          (inviteToken) =>
            Object.values(sessionStorage).some((value) => value.includes(inviteToken)),
          token!
        )
      ).toBe(false)

      const invitation = await pool.query(
        'SELECT status, authorized_role_ids FROM invitations WHERE id = $1',
        [invitationId]
      )
      expect(invitation.rows[0]?.status).toBe('accepted')
      expect(invitation.rows[0]?.authorized_role_ids).toEqual([String(role.id)])

      const users = await pool.query(
        'SELECT id, is_active, provisioning_status FROM users WHERE email = $1',
        [invitedEmail]
      )
      expect(users.rows).toHaveLength(1)
      expect(users.rows[0]?.is_active).toBe(true)
      expect(users.rows[0]?.provisioning_status).toBe('none')

      await invitePage.reload()
      const refreshedState = await invitePage.evaluate(
        (inviteToken) => ({
          path: window.location.pathname,
          accepted: sessionStorage.getItem('access-invite-accepted') === '1',
          inviteSessionPresent: Boolean(sessionStorage.getItem('access-invite-session')),
          tokenStored: Object.values(sessionStorage).some((value) => value.includes(inviteToken)),
        }),
        token!
      )
      expect(refreshedState).toEqual({
        path: new URL(inviteUrl).pathname,
        accepted: true,
        inviteSessionPresent: false,
        tokenStored: false,
      })
      await expect(invitePage.getByRole('heading', { name: 'Invitation accepted' })).toBeVisible()
      await expect(invitePage.getByRole('link', { name: 'Sign in' })).toBeVisible()

      const replay = await invitePage.evaluate(
        async ({ invitationId, token }) => {
          const response = await fetch('/api/access-suite/auth/invitations/accept', {
            method: 'POST',
            credentials: 'include',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ invitationId, token }),
          })
          return { status: response.status, body: await response.json().catch(() => null) }
        },
        { invitationId, token }
      )
      expect(
        Boolean(replay.status >= 400 || replay.body?.error || replay.body?.status !== true)
      ).toBe(true)

      const malformedId = randomUUID()
      const malformed = await invitePage.evaluate(async (id) => {
        const response = await fetch('/api/access-suite/auth/invitations/accept', {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ invitationId: id, token: 'malformed-token' }),
        })
        return { status: response.status, body: await response.json().catch(() => null) }
      }, malformedId)
      expect(
        Boolean(malformed.status >= 400 || malformed.body?.error || malformed.body?.status !== true)
      ).toBe(true)
      const malformedPage = await guestContext.newPage()
      await malformedPage.goto(`${accessSuiteE2eBaseUrl}/invite/accept?token=malformed-token`)
      await expect(
        malformedPage.getByRole('heading', { name: 'Invitation unavailable' })
      ).toBeVisible()

      const expiredEmail = `expired-${randomUUID()}@example.test`
      const expiredResult = await page.evaluate(
        async ({ email, roleId }) => {
          const response = await fetch('/api/access-suite/invitations/invite', {
            method: 'POST',
            credentials: 'include',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              email,
              firstName: 'Expired',
              lastName: 'E2E',
              roleIds: [String(roleId)],
            }),
          })
          return { status: response.status, body: await response.json().catch(() => null) }
        },
        { email: expiredEmail, roleId: role.id }
      )
      expect(expiredResult.status).toBe(200)
      const expiredId = expiredResult.body?.invitationId as string
      const expiredUrl = expiredResult.body?.inviteUrl as string
      await pool.query(
        "UPDATE invitations SET status = 'expired', expires_at = NOW() - INTERVAL '1 second' WHERE id = $1",
        [expiredId]
      )
      const expiredPage = await guestContext.newPage()
      await expiredPage.goto(expiredUrl)
      await expect(
        expiredPage.getByRole('heading', { name: 'Invitation unavailable' })
      ).toBeVisible()
      const expiredUsers = await pool.query('SELECT id FROM users WHERE email = $1', [expiredEmail])
      expect(expiredUsers.rows).toHaveLength(0)
      expect(browserErrors).toEqual([])
    } finally {
      await guestContext.close()
    }
  } finally {
    await pool.end()
  }
})
