import { expect, type Page } from '@playwright/test'
import { Pool } from 'pg'
import { messageIds, nextLoginOtp } from '../../fixtures/admin-host/mailpit.mjs'
import { accessSuiteAdminRoute, accessSuiteE2eBaseUrl } from '../fixtures'

/**
 * Loopback browser contexts share one IP, and OTP sending allows one code per 30 s per IP. Clear the
 * limiter table of the disposable fixture database so independent scenarios do not trip over each other.
 */
export async function resetFixtureRateLimits() {
  if (!process.env.DATABASE_URL) return
  const pool = new Pool({ connectionString: process.env.DATABASE_URL })
  try {
    await pool.query('DELETE FROM pas_rate_limits')
  } finally {
    await pool.end()
  }
}

export async function loginWithOtp(
  page: Page,
  user: { email: string; password: string },
  opts?: { otp?: string; onOtpVisible?: () => Promise<void> }
) {
  await resetFixtureRateLimits()
  await page.goto(`${accessSuiteE2eBaseUrl}${accessSuiteAdminRoute}/login`)
  await page.locator('#field-email').fill(user.email)
  await page.locator('#field-password').fill(user.password)
  const mailed = opts?.otp ? new Set() : await messageIds()
  await page.locator('button[type="submit"]').click()

  const otpField = page
    .locator('input[name="code"], input#field-code, input[inputmode="numeric"]')
    .first()
  await expect(otpField).toBeVisible({ timeout: 20_000 })
  await opts?.onOtpVisible?.()
  const otp = opts?.otp ?? (await nextLoginOtp(user.email, mailed))
  await otpField.fill(otp)
  await page.locator('button[type="submit"]').click()
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 30_000 })
  await expect(page).not.toHaveURL(/\/login$/)
}

export async function openUserFooterLogout(page: Page, email: string) {
  const nav = page.locator('aside.nav')
  const openNav = page.getByRole('button', { name: /^(open menu|otwórz menu)$/i })
  const trigger = nav.getByRole('button').filter({ hasText: email })
  await expect(nav).toHaveClass(/nav--nav-hydrated/)
  if (await openNav.isVisible()) await openNav.click()
  await trigger.press('Enter')
  await page.getByRole('menuitem', { name: /log out|wyloguj/i }).click()
  const confirm = page.getByRole('button', { name: /^(log out|wyloguj.*)$/i })
  await expect(confirm).toBeVisible()
  return confirm
}
