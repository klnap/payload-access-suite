import { expect, test } from '@playwright/test'
import { accessSuiteE2eBaseUrl, accessSuiteFixtures } from './fixtures'
import { loginWithOtp } from './helpers/login'

test.describe('Roles permissions matrix', () => {
  test('role edit exposes the permission matrix with accessible operation headings', async ({
    page,
  }) => {
    await loginWithOtp(page, accessSuiteFixtures.superAdmin)
    await page.goto(`${accessSuiteE2eBaseUrl}/collections/roles`)
    await page.getByRole('link', { name: 'E2E Writer' }).first().click()
    await page.waitForURL(/\/collections\/roles\/[^/?]+$/)

    const matrix = page.getByRole('region', { name: 'Role permissions' })
    await expect(matrix).toBeVisible()
    await expect(
      matrix.locator(
        'input[name^="pas-sessions-"],input[name^="pas-accounts-"],input[name^="pas-verifications-"]'
      )
    ).toHaveCount(0)
    const blockSelector =
      'input[name="private-projects.details.private-project-details.summary-read"]'
    const blockField = matrix.locator(blockSelector)
    const privateProjects = matrix
      .locator('.access-matrix-card')
      .filter({ has: page.locator('input[name="private-projects-read"]') })
    await privateProjects.locator('.access-matrix-expand').click()
    await privateProjects.getByRole('button', { name: 'Expand Private Project Details' }).click()
    await expect(blockField).toBeVisible()
    const row = privateProjects
      .locator('.access-matrix-row-grid')
      .filter({ has: page.locator(blockSelector) })
    const padding = await row.evaluate((el) => getComputedStyle(el).paddingBlockStart)
    expect(Number.parseFloat(padding)).toBeGreaterThanOrEqual(8)
    await expect(page.locator('.access-matrix-heads-row')).not.toContainText(/resource/i)
    const initial = await blockField.isChecked()
    await blockField.setChecked(!initial)
    await expect(blockField).toBeChecked({ checked: !initial })
    await blockField.setChecked(initial)
    await privateProjects.locator('.access-matrix-expand').click()
    await expect(page.locator('.access-permissions-matrix')).toHaveCSS(
      '--access-matrix-inset-x',
      '16px'
    )
    for (const operation of ['create', 'read', 'update', 'delete']) {
      await expect(
        page.getByRole('listitem').filter({ hasText: new RegExp(`^${operation}$`) })
      ).toBeVisible()
    }

    const headings = page.locator('.access-matrix-heads-row [role="listitem"]')
    const cells = privateProjects.locator(
      '.access-matrix-header .access-matrix-row-grid > span:nth-child(n + 3)'
    )
    await expect(cells).toHaveCount(await headings.count())
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 720 })
      await matrix.evaluate((el) => {
        el.scrollLeft = el.scrollWidth
      })
      const offset = await matrix.evaluate((el) => el.scrollLeft)
      if (width <= 390) expect(offset).toBeGreaterThan(0)
      await expect
        .poll(() => page.locator('.access-matrix-heads-scroll').evaluate((el) => el.scrollLeft))
        .toBe(offset)
      for (const [index, heading] of (await headings.all()).entries()) {
        const head = await heading.boundingBox()
        const cell = await cells.nth(index).boundingBox()
        expect(cell?.width).toBeGreaterThanOrEqual(72)
        expect(cell?.x).toBeCloseTo(head?.x ?? -1, 0)
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }

    await page.goto(`${accessSuiteE2eBaseUrl}/collections/roles`)
    await page.getByRole('link', { name: 'Super Admin', exact: true }).click()
    await expect(page.getByText('System role', { exact: true })).toBeVisible()
    await expect(page.getByText(/grants all Access Suite permissions/)).toBeVisible()
    await expect(page.getByRole('region', { name: 'Role permissions' })).toHaveCount(0)
    await expect(page.locator('#action-save, .doc-controls__dots')).toHaveCount(0)
  })

  test('matrix row controls preserve checkbox interaction and child state', async ({ page }) => {
    await loginWithOtp(page, accessSuiteFixtures.superAdmin)
    await page.goto(`${accessSuiteE2eBaseUrl}/collections/roles`)
    await page.getByRole('link', { name: 'E2E Writer' }).first().click()
    await page.waitForURL(/\/collections\/roles\/[^/?]+$/)

    const projectRow = page
      .getByRole('region', { name: 'Role permissions' })
      .locator('.access-matrix-card')
      .first()
    const expand = projectRow.locator('.access-matrix-expand')
    const headerPermission = projectRow.getByRole('checkbox', { name: 'Projects: update' })
    const fieldPermission = projectRow.getByRole('checkbox', {
      includeHidden: true,
      name: 'Title: update',
    })

    await expect(expand).toHaveAttribute('aria-expanded', 'false')
    await expect(expand).toHaveAccessibleName('Expand Projects')
    await expect(fieldPermission).toBeHidden()
    await expect(fieldPermission).toBeAttached()

    await expand.click()
    await expect(expand).toHaveAttribute('aria-expanded', 'true')
    await expect(expand).toHaveAccessibleName('Collapse Projects')
    await expect(fieldPermission).toBeVisible()
    const changedFieldValue = !(await fieldPermission.isChecked())
    await fieldPermission.setChecked(changedFieldValue)

    await page.getByRole('button', { name: 'Collapse Projects' }).click()
    await expect(expand).toHaveAttribute('aria-expanded', 'false')
    await expect(expand).toHaveAccessibleName('Expand Projects')
    await expect(fieldPermission).toBeHidden()
    await expect(fieldPermission).toBeAttached()

    await expand.click()
    await expect(projectRow.getByRole('checkbox', { name: 'Title: update' })).toBeChecked({
      checked: changedFieldValue,
    })

    await page.getByRole('button', { name: 'Collapse Projects' }).click()
    await headerPermission.click()
    await expect(expand).toHaveAttribute('aria-expanded', 'false')
    await expect(fieldPermission).toBeHidden()

    await expand.click()
    await expect(expand).toHaveAttribute('aria-expanded', 'true')
  })

  test('keyboard permission changes persist in both directions', async ({ page }) => {
    await loginWithOtp(page, accessSuiteFixtures.superAdmin)
    await page.goto(`${accessSuiteE2eBaseUrl}/collections/roles`)
    await page.getByRole('link', { name: 'E2E Writer' }).first().click()
    await page.waitForURL(/\/collections\/roles\/[^/?]+$/)

    const grant = page.getByRole('checkbox', { name: 'Projects: update', exact: true })
    const save = page.getByRole('button', { name: /^Save$/ }).first()
    await expect(grant).toBeVisible()
    await expect(grant).toBeChecked()
    await expect(grant).toBeEnabled()

    for (const checked of [false, true]) {
      const patchPromise = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          /\/api\/roles\/[^/?]+(?:\?|$)/.test(response.url())
      )
      await grant.evaluate((input) => {
        input.addEventListener(
          'change',
          () => input.setAttribute('data-matrix-change', String(input.checked)),
          { once: true }
        )
      })
      if (checked) {
        await grant.evaluate((target) => {
          const focusable = Array.from(
            document.querySelectorAll<HTMLElement>(
              'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])'
            )
          ).filter(
            (element) => !element.matches(':disabled') && element.getClientRects().length > 0
          )
          const index = focusable.indexOf(target as HTMLElement)
          if (index < 1) throw new Error('Permission checkbox has no preceding tab stop')
          focusable[index - 1].focus()
        })
        await page.keyboard.press('Tab')
        await expect(grant).toBeFocused()
        expect(await grant.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
        await page.keyboard.press(' ')
      } else {
        await grant.click()
      }
      await expect(grant).toHaveAttribute('data-matrix-change', String(checked))
      await expect(grant).toBeChecked({ checked })
      await save.click()

      const response = await patchPromise
      expect(response.status()).toBe(200)
      const { doc } = await response.json()
      expect(doc.permissions.collections.projects.update).toBe(checked)
      await expect(save).toBeDisabled({ timeout: 15_000 })

      await page.reload()
      await expect(grant).toBeEnabled()
      await expect(
        page.locator('.access-permissions-matrix input[type="checkbox"][name="projects-update"]')
      ).toBeChecked({ checked })
      if (checked) {
        await page.getByRole('button', { name: 'Expand Projects' }).click()
        await expect(page.getByRole('checkbox', { name: 'Title: update' })).toBeChecked()
      } else {
        await page.getByRole('button', { name: 'Expand Projects' }).click()
        // Field grants are edited independently; collection grants still gate actual collection access.
        await expect(page.getByRole('checkbox', { name: 'Title: update' })).toBeEnabled()
      }
    }
  })
})
