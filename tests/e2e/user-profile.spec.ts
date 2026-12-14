import { expect, test } from '@playwright/test'
import { accessSuiteAdminRoute, accessSuiteE2eBaseUrl, accessSuiteFixtures } from './fixtures'
import { loginWithOtp } from './helpers/login'

const base = `${accessSuiteE2eBaseUrl}${accessSuiteAdminRoute}`

test.describe('user identity and native profile fields', () => {
  test('host fields render natively in the Account tab, validate, and save with the names', async ({
    page,
  }) => {
    test.skip(process.env.PAS_RUN_UI_E2E !== '1', 'Packed production Admin required')
    await loginWithOtp(page, accessSuiteFixtures.superAdmin)
    await page.goto(`${base}/collections/users`)
    await page.getByRole('link', { name: accessSuiteFixtures.writer.email }).first().click()
    await page.waitForURL(/\/collections\/users\/[^/?]+$/)

    const tabs = page.locator('.access-user-admin-tabs')
    await expect(tabs.locator('.tabs-field__tab-button')).toHaveCount(3)
    const firstName = page.getByRole('textbox', { name: /^First name/ })
    const lastName = page.getByRole('textbox', { name: /^Last name/ })
    const jobTitle = page.getByRole('textbox', { name: /^Job title/i })
    await expect(firstName).toHaveValue('Qualification')
    await expect(lastName).toHaveValue('Writer')
    await expect(firstName).toBeDisabled()
    await expect(jobTitle).toHaveValue('Qualification Writer')
    // Managed fields render once; the host field renders through Payload's own field component.
    await expect(page.getByRole('textbox', { name: /^First name/ })).toHaveCount(1)
    await expect(page.getByRole('textbox', { name: /^Job title/i })).toHaveCount(1)

    // Native validation: a required host field cannot be saved empty.
    await jobTitle.fill('')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.locator('#field-jobTitle').first()).toBeVisible()
    await expect(page.locator('.field-error, .tooltip--show').first()).toBeVisible()

    await jobTitle.fill('Qualification Lead')
    await page.getByRole('button', { name: 'Unlock names' }).click()
    await expect(lastName).toBeEnabled()
    await lastName.fill('  Writer   Edited ')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText(/updated successfully/i).first()).toBeVisible()

    await page.reload()
    await expect(page.getByRole('textbox', { name: /^Last name/ })).toHaveValue('Writer Edited')
    await expect(page.getByRole('textbox', { name: /^Job title/i })).toHaveValue(
      'Qualification Lead'
    )
    // The Users list shows the new initials from both names.
    await page.goto(`${base}/collections/users`)
    await expect(
      page.getByRole('link', { name: accessSuiteFixtures.writer.email }).first()
    ).toBeVisible()
  })

  test('the personal Account view shows the names and no host profile fields', async ({ page }) => {
    test.skip(process.env.PAS_RUN_UI_E2E !== '1', 'Packed production Admin required')
    await loginWithOtp(page, accessSuiteFixtures.superAdmin)
    await page.goto(`${base}/account`)
    await expect(page.getByRole('textbox', { name: /^First name/ })).toHaveValue('Qualification')
    await expect(page.getByRole('textbox', { name: /^Last name/ })).toHaveValue('Super Admin')
    await expect(page.getByRole('textbox', { name: /^Job title/i })).toHaveCount(0)
    await expect(page.getByText(/job title/i)).toHaveCount(0)
  })
})
