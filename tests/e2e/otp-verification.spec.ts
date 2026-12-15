import { expect, type Page, test } from '@playwright/test'
import { accessSuiteAdminRoute } from './fixtures'

const login = `${accessSuiteAdminRoute}/login`
const email = 'alex@example.test'

async function openChallenge(page: Page) {
  await page.route('**/auth/sign-in/email', (route) =>
    route.fulfill({ json: { twoFactorRedirect: true } })
  )
  await page.goto(login)
  await page.locator('#field-email').fill(email)
  await page.locator('#field-password').fill('synthetic')
  await page.locator('button[type=submit]').click()
  await expect(page.getByText(email)).toBeVisible()
  await expect(page.locator('.access-otp-code-field__cell').first()).toBeFocused()
}

test('OTP accepts keyboard editing, paste and autofill, then verifies only on submit', async ({
  page,
}) => {
  await page.route('**/login-otp/send', (route) => route.fulfill({ json: { status: true } }))
  let attempts = 0
  let release = () => {}
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/login-otp/verify', async (route) => {
    attempts++
    await wait
    if (attempts > 2) return route.fulfill({ json: { status: true } })
    return route.fulfill({
      status: 400,
      json: { code: attempts === 1 ? 'INVALID_CODE' : 'OTP_HAS_EXPIRED' },
    })
  })
  await openChallenge(page)
  const cells = page.locator('.access-otp-code-field__cell')
  const first = cells.first()
  const verify = page.locator('button[type=submit]')
  await expect(cells).toHaveCount(6)
  await expect(first).toHaveAttribute('autocomplete', 'one-time-code')
  await page.keyboard.type('12')
  await expect(cells.nth(2)).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.type('3')
  await expect(cells.nth(1)).toHaveValue('3')
  await page.keyboard.press('Backspace')
  await expect(cells.nth(1)).toHaveValue('')
  await page.keyboard.press('ArrowLeft')
  await expect(first).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(cells.nth(1)).toBeFocused()
  await expect(verify).toBeDisabled()
  await first.focus()
  await first.evaluate((input) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', '123456')
    input.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
    )
  })
  await expect(verify).toBeEnabled()
  await page.keyboard.press('Tab')
  await expect(verify).toBeFocused()
  expect(attempts).toBe(0)
  await page.keyboard.press('Enter')
  await expect(verify).toHaveText('Verifying…')
  await expect(verify).toBeDisabled()
  await page.keyboard.press('Enter')
  release()
  const error = page.locator('.payload-toast-item.toast-error .toast-title')
  await expect(page.locator('.access-otp [role=alert]')).toHaveCount(0)
  await expect(error).toHaveText('Invalid code. Please try again.')
  await expect(first).toHaveAttribute('aria-invalid', 'true')
  await expect(first).toHaveAccessibleDescription('Invalid code. Please try again.')
  await expect(first).toBeFocused()
  await first.fill('654321')
  await expect(first).not.toHaveAttribute('aria-invalid', 'true')
  await expect(first).toHaveAccessibleDescription('')
  await page.keyboard.press('Enter')
  await expect(error).toHaveText('This code has expired. Request a new code.')
  await page.route(
    (url) => url.pathname === (accessSuiteAdminRoute || '/'),
    (route) => route.fulfill({ contentType: 'text/html', body: '<main>Done</main>' })
  )
  await first.fill('123456')
  await verify.click()
  await expect(page.getByRole('main')).toHaveText('Done')
  expect(attempts).toBe(3)
})

test('OTP resend honors the window, server retry time and pending state', async ({ page }) => {
  await page.clock.install()
  let sends = 0
  let release = () => {}
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/login-otp/send', async (route) => {
    sends++
    if (sends === 2)
      return route.fulfill({ status: 429, headers: { 'X-Retry-After': '7' }, json: {} })
    if (sends === 3) await wait
    return route.fulfill({ json: { status: true } })
  })
  await openChallenge(page)
  const resend = page.getByRole('button', { name: 'Resend code', exact: true })
  const timer = page.locator('.access-otp-resend-label')
  await expect(timer).toHaveText(/^Resend code in (30|29) s$/)
  await page.clock.fastForward(31000)
  await resend.click()
  await expect(page.locator('.payload-toast-item.toast-error .toast-title')).toHaveText(
    'Too many codes requested. Please try again later.'
  )
  await expect(timer).toHaveText(/^Resend code in [67] s$/)
  await page.clock.fastForward(8000)
  await resend.click()
  await expect(resend).toBeDisabled()
  release()
  await expect(
    page
      .locator('.payload-toast-item.toast-success')
      .getByText('A new verification code has been sent.')
  ).toBeVisible()
  await expect(timer).toBeVisible()
  expect(sends).toBe(3)
  await page.getByRole('button', { name: 'Back to login' }).click()
  await expect(page.locator('#field-email')).toBeVisible()
})

test('OTP returns to login after the challenge expires', async ({ page }) => {
  await page.route('**/login-otp/send', (route) => route.fulfill({ json: { status: true } }))
  await page.route('**/login-otp/verify', (route) =>
    route.fulfill({ status: 401, json: { code: 'INVALID_TWO_FACTOR_COOKIE' } })
  )
  await openChallenge(page)
  const first = page.locator('.access-otp-code-field__cell').first()
  await first.fill('123456')
  await page.keyboard.press('Enter')
  await expect(page.locator('.payload-toast-item.toast-error .toast-title')).toContainText(
    'sign-in attempt has expired'
  )
  await expect(first).toHaveValue('')
  await expect(first).toBeDisabled()
  await expect(page.locator('.access-otp-resend')).toBeEmpty()
  await page.getByRole('button', { name: 'Back to login' }).click()
  await expect(page.locator('#field-email')).toBeVisible()
})

test('guest validation focuses the first invalid input and only announces one toast', async ({
  page,
}) => {
  await page.goto(login)
  await expect(page.locator('.access-guest-controls button')).toHaveCount(1)
  await expect(page.getByText(/^Language:/)).toHaveCount(0)
  await page.locator('button[type=submit]').click()
  await expect(page.locator('#field-email')).toBeFocused()
  await expect(page.locator('input[aria-invalid=true]')).toHaveCount(2)
  await expect(page.locator('.payload-toast-item.toast-error')).toHaveCount(1)
  await expect(page.locator('.payload-toast-item.toast-error')).toHaveAttribute(
    'data-y-position',
    'bottom'
  )
  await expect(page.locator('.payload-toast-item.toast-error')).toHaveAttribute(
    'data-x-position',
    'right'
  )
  await expect(page.locator('form [role=alert], form .field-error')).toHaveCount(0)
})

test('a rejected login redirect announces once and strips the error from the URL', async ({
  page,
}) => {
  await page.goto(`${login}?authError=access_denied&error_description=internal-detail`)
  const error = page.locator('.payload-toast-item.toast-error')
  await expect(error).toHaveCount(1)
  await expect(error).not.toContainText('internal-detail')
  await expect(page).not.toHaveURL(/authError|error_description/)
  await page.reload()
  await expect(page.locator('button[type=submit]')).toBeEnabled()
  await expect(error).toHaveCount(0)
})

test('login failure never exposes server diagnostics', async ({ page }) => {
  await page.route('**/auth/sign-in/email', (route) =>
    route.fulfill({ status: 500, json: { message: 'internal-detail' } })
  )
  await page.goto(login)
  await page.locator('#field-email').fill(email)
  await page.locator('#field-password').fill('synthetic')
  await page.locator('button[type=submit]').click()
  await expect(page.locator('.payload-toast-item.toast-error .toast-title')).toHaveText(
    'Something went wrong.'
  )
  await expect(page.locator('body')).not.toContainText('internal-detail')
})
