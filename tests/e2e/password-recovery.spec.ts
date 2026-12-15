import { expect, test } from '@playwright/test'
import { Pool } from 'pg'
import { messageIds, messageLink, waitForMessage } from '../fixtures/admin-host/mailpit.mjs'
import { accessSuiteE2eBaseUrl, accessSuiteFixtures } from './fixtures'
import { loginWithOtp } from './helpers/login'

test('password recovery completes once in production and invalidates the previous session', async ({
  browser,
  page,
}) => {
  test.skip(!process.env.PAS_TEST_MAILPIT_URL, 'synthetic recovery mail capture is required')

  const previousSessionContext = await browser.newContext()
  try {
    const previousSessionPage = await previousSessionContext.newPage()
    await loginWithOtp(previousSessionPage, accessSuiteFixtures.recovery)

    const seen = await messageIds()
    await page.goto(`${accessSuiteE2eBaseUrl}/forgot`)
    await page.locator('#field-forgot-email').fill(accessSuiteFixtures.recovery.email)
    await page.getByRole('button', { name: 'Send reset link' }).click()
    await expect(page.locator('p[role="status"]')).toContainText(
      "you'll receive a password reset link"
    )
    const resetMessage = await waitForMessage(accessSuiteFixtures.recovery.email, seen, /reset/i)
    const token = messageLink(resetMessage, '/reset-password').searchParams.get('token')!
    await page.goto(`${accessSuiteE2eBaseUrl}/reset-password?token=invalid-synthetic-token`)
    await page.locator('#field-reset-password').fill('Recovery-E2E-9x!Invalid')
    await page.locator('#field-reset-confirm').fill('Recovery-E2E-9x!Invalid')
    await page.getByRole('button', { name: 'Reset password' }).click()
    await expect(page.locator('.payload-toast-item.toast-error')).toContainText(
      'This link is invalid or has expired.'
    )

    const databaseUrl = process.env.DATABASE_URL
    if (!databaseUrl)
      throw new Error('DATABASE_URL is required for disposable recovery expiry setup')
    const pool = new Pool({ connectionString: databaseUrl })
    try {
      const expired = await pool.query(
        `UPDATE pas_verifications
         SET expires_at = now() - interval '1 minute'
         WHERE value = (SELECT id::text FROM users WHERE email = $1)
           AND invitation_id IS NULL
           AND expires_at > now()`,
        [accessSuiteFixtures.recovery.email]
      )
      expect(expired.rowCount).toBeGreaterThan(0)
    } finally {
      await pool.end()
    }
    const expiredUrl = `${accessSuiteE2eBaseUrl}/reset-password?token=${encodeURIComponent(token)}`
    await page.goto(expiredUrl)
    await page.locator('#field-reset-password').fill('Recovery-E2E-9x!Expired')
    await page.locator('#field-reset-confirm').fill('Recovery-E2E-9x!Expired')
    await page.getByRole('button', { name: 'Reset password' }).click()
    await expect(page.locator('.payload-toast-item.toast-error')).toContainText(
      'This link is invalid or has expired.'
    )

    const seenBeforeRetry = await messageIds()
    await page.goto(`${accessSuiteE2eBaseUrl}/forgot`)
    await page.locator('#field-forgot-email').fill(accessSuiteFixtures.recovery.email)
    await page.getByRole('button', { name: 'Send reset link' }).click()
    await expect(page.locator('p[role="status"]')).toContainText(
      "you'll receive a password reset link"
    )
    const replacement = await waitForMessage(
      accessSuiteFixtures.recovery.email,
      seenBeforeRetry,
      /reset/i
    )
    const validToken = messageLink(replacement, '/reset-password').searchParams.get('token')!
    expect(validToken !== token).toBe(true)
    const resetUrl = `${accessSuiteE2eBaseUrl}/reset-password?token=${encodeURIComponent(validToken)}`
    await page.goto(resetUrl)
    await page.locator('#field-reset-password').fill('Recovery-E2E-9x!Changed')
    await page.locator('#field-reset-confirm').fill('Recovery-E2E-9x!Changed')
    await page.getByRole('button', { name: 'Reset password' }).click()
    await expect(page.locator('.payload-toast-item.toast-success')).toContainText(
      'Password updated. You can now sign in.'
    )
    await expect(page).not.toHaveURL(/token=/)

    const staleSession = await previousSessionPage.request.get(
      `${accessSuiteE2eBaseUrl}/api/access-suite/auth/get-session`
    )
    expect(staleSession.ok()).toBe(true)
    expect((await staleSession.json())?.session ?? null).toBeNull()
    await previousSessionPage.goto(`${accessSuiteE2eBaseUrl}/collections/projects`)
    await expect(previousSessionPage).toHaveURL(/\/login/)

    await page.goto(resetUrl)
    await page.locator('#field-reset-password').fill('Recovery-E2E-9x!Again')
    await page.locator('#field-reset-confirm').fill('Recovery-E2E-9x!Again')
    await page.getByRole('button', { name: 'Reset password' }).click()
    await expect(page.locator('.payload-toast-item.toast-error')).toContainText(
      'This link is invalid or has expired.'
    )

    await loginWithOtp(page, {
      email: accessSuiteFixtures.recovery.email,
      password: 'Recovery-E2E-9x!Changed',
    })
    await expect(page).not.toHaveURL(/\/login$/)
  } finally {
    await previousSessionContext.close()
  }
})
