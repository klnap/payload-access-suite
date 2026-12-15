import { expect, test } from '@playwright/test'
import { accessSuiteE2eBaseUrl, accessSuiteFixtures } from './fixtures'
import { loginWithOtp, openUserFooterLogout, resetFixtureRateLimits } from './helpers/login'

test.describe
  .serial('Access Suite lifecycle E02–E25', () => {
    test('E02 Super Admin OTP login reaches admin', async ({ page }) => {
      await loginWithOtp(page, accessSuiteFixtures.superAdmin)
      await expect(page.getByRole('link', { name: 'Redirects', exact: true })).toBeAttached()
    })

    test('E03 footer logout + modal (D2a)', async ({ page }) => {
      await loginWithOtp(page, accessSuiteFixtures.superAdmin)
      const signOut = '**/api/access-suite/auth/sign-out'
      await page.route(signOut, (route) =>
        route.fulfill({ status: 503, json: { message: 'Fixture temporarily unavailable' } })
      )
      await (await openUserFooterLogout(page, accessSuiteFixtures.superAdmin.email)).click()
      await expect(page.getByText('An error has occurred.', { exact: true })).toBeVisible()
      const session = `${accessSuiteE2eBaseUrl}/api/access-suite/auth/get-session`
      const activeSession = await page.request.get(session)
      expect(activeSession.ok()).toBe(true)
      expect((await activeSession.json())?.session).toBeTruthy()
      await page.unroute(signOut)

      const response = page.waitForResponse((res) =>
        new URL(res.url()).pathname.endsWith('/api/access-suite/auth/sign-out')
      )
      await (await openUserFooterLogout(page, accessSuiteFixtures.superAdmin.email)).click()
      expect((await response).ok()).toBe(true)
      await expect(page).toHaveURL(/\/login/, { timeout: 20_000 })
      const endedSession = await page.request.get(session)
      expect(endedSession.ok()).toBe(true)
      expect((await endedSession.json())?.session ?? null).toBeNull()
      await page.goto(`${accessSuiteE2eBaseUrl}/collections/projects`)
      await expect(page).toHaveURL(/\/login/)
    })

    test('E03b deep link redirects to login (D2c)', async ({ page }) => {
      await page.goto(`${accessSuiteE2eBaseUrl}/collections/projects`)
      await expect(page).toHaveURL(/\/login/, { timeout: 15_000 })
      expect(page.url()).toMatch(/redirect=/)
    })

    test('E04 wrong OTP rejected', async ({ page }) => {
      await resetFixtureRateLimits()
      await page.goto(`${accessSuiteE2eBaseUrl}/login`)
      await page.locator('#field-email').fill(accessSuiteFixtures.superAdmin.email)
      await page.locator('#field-password').fill(accessSuiteFixtures.superAdmin.password)
      await page.locator('button[type="submit"]').click()
      const otpField = page
        .locator('input[name="code"], input#field-code, input[inputmode="numeric"]')
        .first()
      await expect(otpField).toBeVisible({ timeout: 20_000 })
      await expect(
        page.getByText(accessSuiteFixtures.superAdmin.email, { exact: true })
      ).toBeVisible()
      await otpField.fill('000000')
      await page.locator('button[type="submit"]').click()
      await expect(
        page
          .locator('.payload-toast-item.toast-error')
          .filter({ hasText: /invalid|incorrect|nieprawidłowy/i })
      ).toBeVisible({
        timeout: 15_000,
      })
    })

    test('E05 forgot page loads (enumeration-safe shell)', async ({ page }) => {
      await page.goto(`${accessSuiteE2eBaseUrl}/forgot`)
      await expect(page.locator('form').first()).toBeVisible()
      await page.locator('#field-email, input[name="email"]').first().fill('unknown@example.test')
      await page.locator('button[type="submit"]').click()
      await expect(page.getByText(/check your email|sprawdź|e-mail/i)).toBeVisible({
        timeout: 15_000,
      })
    })

    test('E14 reader blocked on projects create', async ({ page }) => {
      await loginWithOtp(page, accessSuiteFixtures.reader)
      await page.goto(`${accessSuiteE2eBaseUrl}/collections/projects/create`)
      await expect(page.getByRole('heading', { name: /unauthorized/i })).toBeVisible({
        timeout: 15_000,
      })
    })

    test('E21 noroles cannot open Access users', async ({ page }) => {
      await loginWithOtp(page, accessSuiteFixtures.noroles)
      const pageResponse = await page.goto(`${accessSuiteE2eBaseUrl}/collections/users`)
      // Payload conceals a collection the user cannot read as a not-found page.
      expect(pageResponse?.status()).toBe(404)
      const apiResponse = await page.request.get(`${accessSuiteE2eBaseUrl}/api/users?limit=1`)
      expect(apiResponse.status()).toBeGreaterThanOrEqual(400)
      expect(apiResponse.status()).toBeLessThan(500)
    })

    // The session-ended view is transitional by design: it renders for guests, signs out to clear any
    // stale session cookie, then navigates to login with the `redirect` target preserved. The sign-out
    // response is held so the guest view can be asserted without racing that navigation.
    test('E25 session-ended guest view clears the session and returns to login', async ({
      page,
    }) => {
      const target = '/collections/projects'
      const redirect = `redirect=${encodeURIComponent(target)}`
      let release = () => {}
      const held = new Promise<void>((resolve) => {
        release = resolve
      })
      await page.route('**/api/access-suite/auth/sign-out', async (route) => {
        await held
        await route.continue()
      })

      await page.goto(`${accessSuiteE2eBaseUrl}/session-ended?${redirect}`)
      await expect(page.getByRole('heading', { name: 'Session ended' })).toBeVisible()
      await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
        'href',
        new RegExp(`/login\\?${redirect.replace('?', '\\?')}$`)
      )
      await expect(page.locator('aside.nav')).toHaveCount(0)

      release()
      await expect(page).toHaveURL(new RegExp(`/login\\?${redirect}$`), { timeout: 20_000 })
      const ended = await page.request.get(
        `${accessSuiteE2eBaseUrl}/api/access-suite/auth/get-session`
      )
      expect((await ended.json())?.session ?? null).toBeNull()
    })

    test('E25b session-ended for a signed-in browser ends the session without loops', async ({
      page,
    }) => {
      const session = `${accessSuiteE2eBaseUrl}/api/access-suite/auth/get-session`
      const visits: string[] = []
      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame()) visits.push(new URL(frame.url()).pathname)
      })

      await loginWithOtp(page, accessSuiteFixtures.reader)
      expect((await (await page.request.get(session)).json())?.session).toBeTruthy()

      visits.length = 0
      await page.goto(`${accessSuiteE2eBaseUrl}/session-ended?redirect=%2Fcollections%2Fprojects`)
      await expect(page).toHaveURL(/\/login\?redirect=%2Fcollections%2Fprojects$/, {
        timeout: 20_000,
      })
      expect((await (await page.request.get(session)).json())?.session ?? null).toBeNull()
      expect(visits.filter((path) => path.endsWith('/session-ended')).length).toBeLessThanOrEqual(2)

      await page.goto(`${accessSuiteE2eBaseUrl}/collections/projects`)
      await expect(page).toHaveURL(/\/login/)
      await expect(page.locator('aside.nav')).toHaveCount(0)

      await loginWithOtp(page, accessSuiteFixtures.reader)
      await expect(page).not.toHaveURL(/\/login/)
      expect((await (await page.request.get(session)).json())?.session).toBeTruthy()
    })
  })

test.describe('E14 dual session revoke (D14)', () => {
  test('two contexts login; revoke peer invalidates other browser', async ({ browser }) => {
    const ctxA = await browser.newContext()
    const ctxB = await browser.newContext()
    const pageA = await ctxA.newPage()
    const pageB = await ctxB.newPage()

    await loginWithOtp(pageA, accessSuiteFixtures.reader)
    await loginWithOtp(pageB, accessSuiteFixtures.reader)

    await pageA.goto(`${accessSuiteE2eBaseUrl}/account/sessions`)
    await expect(pageA.getByRole('heading', { name: /sessions|sesje/i })).toBeVisible({
      timeout: 15_000,
    })

    const otherSessions = pageA
      .getByRole('list', { name: /active sessions/i })
      .getByRole('listitem')
      .filter({ has: pageA.getByRole('button', { name: /revoke|cofnij|widerrufen/i }) })
    await expect(otherSessions.first()).toBeVisible({ timeout: 15_000 })
    await otherSessions
      .first()
      .getByRole('button', { name: /revoke|cofnij|widerrufen/i })
      .click()
    const revokeResponse = pageA.waitForResponse((response) =>
      new URL(response.url()).pathname.includes('/sessions/revoke')
    )
    await pageA
      .getByRole('button', { name: /^revoke$/i })
      .last()
      .click()
    expect((await revokeResponse).ok()).toBe(true)

    await pageB.goto(`${accessSuiteE2eBaseUrl}/collections/projects`)
    await expect(pageB).toHaveURL(/\/login/, { timeout: 20_000 })

    await ctxA.close()
    await ctxB.close()
  })
})
