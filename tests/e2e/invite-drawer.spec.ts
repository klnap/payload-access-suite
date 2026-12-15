import { expect, type Page, test } from '@playwright/test'
import { Pool } from 'pg'
import { accessSuiteAdminRoute, accessSuiteE2eBaseUrl, accessSuiteFixtures } from './fixtures'
import { loginWithOtp } from './helpers/login'

const base = `${accessSuiteE2eBaseUrl}${accessSuiteAdminRoute}`

async function openDrawer(page: Page) {
  await page.goto(`${base}/collections/invitations`)
  await page.getByRole('button', { name: 'Invite user' }).click()
  const drawer = page.locator('.access-invite-drawer')
  await expect(drawer.getByRole('textbox', { name: /^Email/ })).toBeVisible()
  return drawer
}

async function chooseRole(page: Page, drawer: ReturnType<Page['locator']>, role: string) {
  await drawer.getByRole('combobox', { name: /^Role\b/ }).click()
  await page.locator('.rs__option', { hasText: role }).first().click()
}

test.describe('invitation drawer', () => {
  test('invitation drawer renders the host user fields through Payload form and sends them', async ({
    page,
  }) => {
    test.skip(process.env.PAS_RUN_UI_E2E !== '1', 'Packed production Admin required')
    const invitePosts: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('/invitations/invite')) {
        invitePosts.push(request.postData() ?? '')
      }
    })
    await loginWithOtp(page, accessSuiteFixtures.superAdmin)
    const drawer = await openDrawer(page)

    // Native field components, defaults and access: the host fields appear; the one an administrator cannot create does not.
    const jobTitle = drawer.getByRole('textbox', { name: /^Job title/i })
    await expect(jobTitle).toBeVisible()
    await expect(jobTitle).toHaveValue('Qualification Team')
    await expect(drawer.getByText(/department/i).first()).toBeVisible()
    await expect(drawer.getByRole('textbox', { name: /internal note/i })).toHaveCount(0)
    // Managed fields are not rendered a second time.
    await expect(drawer.getByRole('textbox', { name: /^Email/ })).toHaveCount(1)
    await expect(drawer.getByRole('textbox', { name: /^First name/ })).toHaveCount(1)

    const address = `drawer-${Date.now()}@example.test`
    await drawer.getByRole('textbox', { name: /^Email/ }).fill(address)
    await drawer.getByRole('textbox', { name: /^First name/ }).fill('Drawer')
    await drawer.getByRole('textbox', { name: /^Last name/ }).fill('Invitee')
    await chooseRole(page, drawer, 'E2E Writer')

    // Native validation: the required host field blocks sending, with a single toast.
    await jobTitle.fill('')
    await drawer.getByRole('button', { name: 'Send invitation' }).click()
    await expect(jobTitle).toHaveAttribute('aria-invalid', 'true')
    await expect(page.locator('.payload-toast-item.toast-error')).toHaveCount(1)
    await expect(page.locator('.payload-toast-item.toast-error')).toHaveAttribute(
      'data-y-position',
      'bottom'
    )
    await expect(page.locator('.payload-toast-item.toast-error')).toHaveAttribute(
      'data-x-position',
      'right'
    )
    await expect(drawer.locator('.field-error:visible')).toHaveCount(0)
    expect(invitePosts).toHaveLength(0)

    await jobTitle.fill('Invited Lead')
    // Payload revalidates changed values after its debounce; the error clearing is the observable signal.
    await expect(jobTitle).not.toHaveAttribute('aria-invalid', 'true')
    await drawer.getByRole('button', { name: 'Send invitation' }).click()
    await expect(page.getByText('Invitation sent.').first()).toBeVisible({ timeout: 15_000 })
    expect(invitePosts).toHaveLength(1)
    expect(JSON.parse(invitePosts[0] ?? '{}')).toMatchObject({
      email: address,
      firstName: 'Drawer',
      lastName: 'Invitee',
      data: { jobTitle: 'Invited Lead' },
    })
    expect(JSON.parse(invitePosts[0] ?? '{}').data).not.toHaveProperty('internalNote')

    // The data is stored on the invitation, out of the API's reach, and applied when the invitation is accepted.
    const pool = new Pool({ connectionString: process.env.DATABASE_URL })
    try {
      const { rows } = await pool.query('SELECT user_data FROM invitations WHERE email = $1', [
        address,
      ])
      expect(rows[0]?.user_data).toMatchObject({ jobTitle: 'Invited Lead' })
    } finally {
      await pool.end()
    }
  })

  test('invitation drawer on a host without user fields stays minimal', async ({ page }) => {
    test.skip(process.env.PAS_RUN_UI_E2E !== '1', 'Packed production Admin required')
    const invitePosts: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('/invitations/invite')) {
        invitePosts.push(request.postData() ?? '')
      }
    })
    await loginWithOtp(page, accessSuiteFixtures.superAdmin)
    await page.goto(`${base}/collections/invitations`)
    await page.waitForLoadState('networkidle')
    const before = invitePosts.length
    const serverActions: string[] = []
    page.on('request', (request) => {
      if (request.headers()['next-action']) serverActions.push(request.url())
    })
    await page.getByRole('button', { name: 'Invite user' }).click()
    const drawer = page.locator('.access-invite-drawer')
    await expect(drawer.getByRole('textbox', { name: /^Email/ })).toBeVisible()
    await page.waitForLoadState('networkidle')
    // Only the identity controls: three text inputs and the role select; no form built on the server.
    await expect(drawer.getByRole('textbox')).toHaveCount(3)
    await expect(drawer.locator('form')).toHaveCount(0)
    expect(serverActions).toHaveLength(0)

    const address = `minimal-${Date.now()}@example.test`
    await drawer.getByRole('textbox', { name: /^Email/ }).fill(address)
    await drawer.getByRole('textbox', { name: /^First name/ }).fill('Minimal')
    await drawer.getByRole('textbox', { name: /^Last name/ }).fill('Invitee')
    await chooseRole(page, drawer, 'E2E Writer')
    await drawer.getByRole('button', { name: 'Send invitation' }).click()
    await expect(page.getByText('Invitation sent.').first()).toBeVisible()
    expect(invitePosts).toHaveLength(before + 1)
    expect(JSON.parse(invitePosts.at(-1) ?? '{}')).not.toHaveProperty('data')
  })
})
