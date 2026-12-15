import { expect, test } from '@playwright/test'
import { accessSuiteE2eBaseUrl } from './fixtures'

test.describe('E01 — guest shell', () => {
  test('login uses Payload layout and keeps the theme toggle', async ({ page }) => {
    test.skip(process.env.PAS_RUN_UI_E2E !== '1', 'Packed production Admin required')

    await page.goto(`${accessSuiteE2eBaseUrl}/login`)
    await expect(page.locator('.template-minimal')).toBeVisible()
    await expect(page.locator('.access-guest-login')).toBeVisible()
    await expect(page.locator('.access-guest-login .access-guest-page__title')).toHaveCount(1)
    await expect(page.locator('.access-guest-login')).toHaveCSS('max-width', '448px')
    await expect(page.locator('.access-guest-content')).toHaveCSS('max-width', '400px')
    await expect(page.locator('.login__brand')).toBeVisible()
    await expect(page.locator('.login__brand img')).toHaveCSS('max-width', '240px')
    await expect(page.locator('form.login__form')).toBeVisible()
    await expect(page.locator('.login__form__inputWrap .field-type')).toHaveCount(2)
    const controls = page.locator('.access-guest-controls')
    await expect(controls).toHaveCSS('position', 'fixed')
    await expect(controls.locator('button')).toHaveCount(1)
    await expect(page.getByText(/^Language:/)).toHaveCount(0)
    const inset = await controls.evaluate((el) => {
      const box = el.getBoundingClientRect()
      return { top: box.top, right: innerWidth - box.right }
    })
    expect(inset.top).toBeGreaterThan(0)
    expect(inset.right).toBeCloseTo(inset.top, 0)
    const toggle = controls.locator('.access-guest-theme-toggle')
    await expect(toggle).toBeVisible()
    const html = page.locator('html')
    const theme = await html.getAttribute('data-theme')
    await toggle.click()
    await expect(html).toHaveAttribute('data-theme', theme === 'dark' ? 'light' : 'dark')
  })

  test('forgot password uses Payload field and form layout', async ({ page }) => {
    test.skip(process.env.PAS_RUN_UI_E2E !== '1', 'Packed production Admin required')

    await page.goto(`${accessSuiteE2eBaseUrl}/forgot`)
    await expect(page.locator('h1').first()).toBeVisible()
    await expect(page.locator('h1').first()).toHaveCSS('font-size', '20px')
    await expect(page.locator('form.login__form')).toBeVisible()
    await expect(page.locator('.login__form__inputWrap .field-type.email')).toBeVisible()
    await expect(page.locator('form.login__form')).toHaveCSS('gap', '24px')
  })
})
