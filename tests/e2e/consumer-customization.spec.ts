import { expect, test } from '@playwright/test'
import { accessSuiteE2eBaseUrl, accessSuiteFixtures } from './fixtures'
import { loginWithOtp } from './helpers/login'

test('consumer customization loads Admin CSS on direct guest routes only', async ({ browser }) => {
  test.skip(process.env.PAS_RUN_UI_E2E !== '1', 'Packed production Admin required')
  for (const colorScheme of ['light', 'dark'] as const) {
    const context = await browser.newContext()
    try {
      await context.addCookies([
        { name: 'payload-theme', value: colorScheme, url: accessSuiteE2eBaseUrl },
      ])
      const page = await context.newPage()
      for (const path of [
        '/login',
        '/forgot',
        '/reset-password',
        '/set-password',
        '/invite/accept',
      ]) {
        await page.goto(`${accessSuiteE2eBaseUrl}${path}`)
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
        await expect(page.getByTestId('fixture-provider')).toBeAttached()
        await expect(page.locator('.access-guest-content')).toHaveCSS('max-width', '400px')
        await expect(page.locator('.access-guest-page__title')).toHaveCSS('line-height', '28px')
      }

      const guestRuleCount = await page.evaluate(() => {
        function count(rules: CSSRuleList): number {
          return Array.from(rules).reduce((total, rule) => {
            if (rule instanceof CSSStyleRule) {
              return total + Number(rule.selectorText === '.access-guest-content')
            }
            return total + ('cssRules' in rule ? count((rule as CSSGroupingRule).cssRules) : 0)
          }, 0)
        }
        return Array.from(document.styleSheets).reduce(
          (total, sheet) => total + count(sheet.cssRules),
          0
        )
      })
      expect(guestRuleCount).toBe(1)

      await page.goto(`${accessSuiteE2eBaseUrl}/fixture-frontend`)
      await expect(page.getByRole('heading', { name: 'Fixture frontend' })).toBeVisible()
      await expect(page.getByTestId('frontend-style-probe')).toHaveCSS('max-width', 'none')
      await expect(page.getByTestId('fixture-provider')).toHaveCount(0)
    } finally {
      await context.close()
    }
  }
})

test('consumer customization works with the packed package', async ({ page }) => {
  test.skip(process.env.PAS_RUN_UI_E2E !== '1', 'Packed production Admin required')
  // Dev-server leg: this multi-page journey takes 26-30 s of the default 30 s budget before any load (production: ~9 s).
  test.slow()

  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto(`${accessSuiteE2eBaseUrl}/login`)

  const title = page.locator('.access-guest-page__title')
  await expect(page.getByTestId('fixture-logo')).toBeVisible()
  await expect(title).toHaveCSS('color', 'rgb(1, 81, 133)')

  await loginWithOtp(page, accessSuiteFixtures.superAdmin, {
    onOtpVisible: async () => {
      const grid = page.locator('.access-otp-code-field__grid')
      await expect(grid).toHaveCSS('display', 'grid')
      const width = await grid.evaluate((element) => ({
        client: element.clientWidth,
        scroll: element.scrollWidth,
      }))
      expect(width.scroll).toBeLessThanOrEqual(width.client)
    },
  })
  const adminPage = await page.context().newPage()
  await adminPage.setViewportSize({ width: 1280, height: 900 })
  await adminPage.goto(accessSuiteE2eBaseUrl)
  await expect(adminPage.getByTestId('fixture-admin-marker')).toBeVisible()
  await expect(adminPage.getByTestId('fixture-avatar')).toBeVisible()
  await expect(adminPage.getByTestId('fixture-provider')).toBeAttached()
  await expect(adminPage.locator('.nav__controls')).toBeHidden()
  const footer = adminPage.locator('.nav__scroll > .nav__wrap + div:has([aria-haspopup="menu"])')
  await expect(footer).toBeVisible()
  const sidebarWidth = await adminPage.locator('.nav__scroll').evaluate((element) => {
    const footer = element.querySelector(':scope > .nav__wrap + div:has([aria-haspopup="menu"])')
    return {
      client: element.clientWidth,
      footerWidth: footer?.getBoundingClientRect().width,
      scroll: element.scrollWidth,
    }
  })
  expect(sidebarWidth.scroll).toBeLessThanOrEqual(sidebarWidth.client)
  expect(sidebarWidth.footerWidth).toBeLessThanOrEqual(sidebarWidth.client)

  await adminPage.goto(`${accessSuiteE2eBaseUrl}/collections/invitations`)
  const stepNav = adminPage.locator('.step-nav')
  await expect(stepNav).toContainText('Invitations')
  await expect(adminPage.getByRole('button', { name: 'Access' })).toBeVisible()
  await expect(adminPage.locator('.access-list__invite-slot')).toHaveCSS('display', 'flex')
  await expect(adminPage.locator('.access-list__invite-slot')).toHaveText('Invite')

  for (const collection of ['users', 'roles', 'api-tokens']) {
    await adminPage.goto(`${accessSuiteE2eBaseUrl}/collections/${collection}`)
    await expect(adminPage.locator('.access-user-footer-shell')).toHaveCSS('position', 'absolute')
  }
  await adminPage.goto(`${accessSuiteE2eBaseUrl}/account/sessions`)
  await expect(adminPage.locator('.access-sessions-panel')).toHaveCSS(
    'container-type',
    'inline-size'
  )

  await adminPage.goto(`${accessSuiteE2eBaseUrl}/fixture-help`)
  await expect(adminPage.getByTestId('fixture-help-view')).toBeVisible()

  await adminPage.goto(accessSuiteE2eBaseUrl)
  await adminPage
    .getByRole('button', { name: /^Open Menu$/i })
    .last()
    .click()
  const menuTrigger = adminPage.getByRole('button', { name: /Qualification Super Admin/ })
  await menuTrigger.press('Enter')
  await expect(adminPage.getByText('Fixture theme')).toBeVisible()
  const supportAction = adminPage.getByRole('menuitem', { name: 'Open support' })
  await supportAction.press('Enter')
  await expect(adminPage.getByRole('heading', { name: 'Support panel' })).toBeVisible()
  await expect(supportAction).toBeHidden()
  await adminPage.getByRole('button', { name: 'Close support' }).click()
  await expect(menuTrigger).toBeFocused()

  await adminPage
    .context()
    .addCookies([{ name: 'payload-theme', value: 'dark', url: accessSuiteE2eBaseUrl }])
  await adminPage.goto(`${accessSuiteE2eBaseUrl}/account`)
  await expect(adminPage.locator('html')).toHaveAttribute('data-theme', 'dark')
  const sessionsTab = adminPage.locator('.access-user-admin-tabs .tabs-field__tab-button').nth(1)
  await expect(sessionsTab).toHaveCSS('text-decoration-line', 'none')
  await sessionsTab.hover()
  await expect(sessionsTab).toHaveCSS('text-decoration-line', 'none')
  const memberSince = adminPage.getByLabel('Member since')
  const changePassword = adminPage.getByRole('button', { name: /change password/i })
  const memberSinceBox = await memberSince.boundingBox()
  const changePasswordBox = await changePassword.boundingBox()
  expect(memberSinceBox).not.toBeNull()
  expect(changePasswordBox).not.toBeNull()
  expect(
    changePasswordBox!.y - (memberSinceBox!.y + memberSinceBox!.height)
  ).toBeGreaterThanOrEqual(24)

  await changePassword.click()
  const passwordDrawer = adminPage.locator('.drawer.access-account-password-drawer')
  await expect(passwordDrawer).toBeVisible()
  await expect(passwordDrawer.locator('.render-fields > .field-type.password')).toHaveCount(3)
  await expect(passwordDrawer.locator('.access-form-scope')).toHaveCount(0)
  await expect(passwordDrawer.getByLabel('Current password')).toHaveCSS('height', '40px')
})
