import { expect, test } from '@playwright/test'
import { accessSuiteAdminRoute, accessSuiteE2eBaseUrl, accessSuiteFixtures } from './fixtures'
import { loginWithOtp } from './helpers/login'

// Runs only against the non-root fixture (`PAS_FIXTURE_ADMIN_ROUTE=/admin bun run test:runtime`).
const admin = `${accessSuiteE2eBaseUrl}${accessSuiteAdminRoute}`
const session = `${accessSuiteE2eBaseUrl}/api/access-suite/auth/get-session`
const target = `${accessSuiteAdminRoute}/collections/projects`
const redirect = `redirect=${encodeURIComponent(target)}`

test.describe('non-root Admin base route', () => {
  test.beforeAll(() => {
    if (!accessSuiteAdminRoute) {
      throw new Error('PAS_FIXTURE_ADMIN_ROUTE must name the non-root Admin base route')
    }
  })

  test('session-ended guest view keeps the Admin base route and the redirect target', async ({
    page,
  }) => {
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/api/access-suite/auth/sign-out', async (route) => {
      await held
      await route.continue()
    })

    await page.goto(`${admin}/session-ended?${redirect}`)
    await expect(page.getByRole('heading', { name: 'Session ended' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      `${accessSuiteAdminRoute}/login?${redirect}`
    )
    release()
    await expect(page).toHaveURL(`${admin}/login?${redirect}`, { timeout: 20_000 })
    expect((await (await page.request.get(session)).json())?.session ?? null).toBeNull()
  })

  test('an ended session no longer reaches protected content and fresh sign-in works', async ({
    page,
  }) => {
    const visits: string[] = []
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) visits.push(new URL(frame.url()).pathname)
    })

    await loginWithOtp(page, accessSuiteFixtures.reader)
    expect((await (await page.request.get(session)).json())?.session).toBeTruthy()

    visits.length = 0
    await page.goto(`${admin}/session-ended?${redirect}`)
    await expect(page).toHaveURL(`${admin}/login?${redirect}`, { timeout: 20_000 })
    expect((await (await page.request.get(session)).json())?.session ?? null).toBeNull()
    expect(visits.filter((path) => path.endsWith('/session-ended')).length).toBeLessThanOrEqual(2)

    await page.goto(`${admin}/collections/projects`)
    await expect(page).toHaveURL(new RegExp(`${accessSuiteAdminRoute}/login`))
    await expect(page.locator('aside.nav')).toHaveCount(0)

    await loginWithOtp(page, accessSuiteFixtures.reader)
    await expect(page).not.toHaveURL(/\/login/)
    expect((await (await page.request.get(session)).json())?.session).toBeTruthy()
  })
})
