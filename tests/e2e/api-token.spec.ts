import { expect, request, test } from '@playwright/test'
import pg from 'pg'
import { accessSuiteE2eBaseUrl, accessSuiteFixtures } from './fixtures'
import { loginWithOtp } from './helpers/login'

const { Pool } = pg

test('API token issue, disclosure, authorization and revocation work in production Admin', async ({
  page,
}) => {
  test.skip(!process.env.DATABASE_URL, 'DATABASE_URL is required for persisted-state assertions')

  const pool = new Pool({ connectionString: process.env.DATABASE_URL })
  const machine = await request.newContext({ baseURL: accessSuiteE2eBaseUrl })
  try {
    await loginWithOtp(page, accessSuiteFixtures.reader)
    const projectResponse = await page.request.get(
      `${accessSuiteE2eBaseUrl}/api/private-projects?limit=1`
    )
    expect(projectResponse.status()).toBe(200)
    const project = (await projectResponse.json()).docs[0]
    expect(project.details[0].summary).toBe('Visible summary')
    expect(project.details[0]).not.toHaveProperty('notes')

    await page.goto(`${accessSuiteE2eBaseUrl}/collections/api-tokens`)
    const header = page.locator('.collection-list--api-tokens .list-header')
    await header.getByRole('button', { name: 'Create API token' }).click()
    await expect(page.locator('.access-suite-api-token-drawer .drawer__content')).toHaveCSS(
      'max-width',
      await page.evaluate(() => `${innerWidth}px`)
    )
    const expiration = page.getByLabel('Expiration', { exact: true })
    await expiration.click()
    await expect(page.locator('.react-datepicker__time-list')).toBeVisible()
    const tokenName = page.locator('input[name="access-suite-api-token-name"]')
    await page.getByRole('button', { name: 'Create API token' }).last().click()
    await expect(tokenName).toBeFocused()
    await expect(tokenName).toHaveAttribute('aria-invalid', 'true')
    await expect(page.locator('.payload-toast-item.toast-error')).toHaveCount(1)
    await expect(page.locator('.payload-toast-item.toast-error')).toHaveAttribute(
      'data-y-position',
      'bottom'
    )
    await expect(page.locator('.payload-toast-item.toast-error')).toHaveAttribute(
      'data-x-position',
      'right'
    )
    const drawer = page.locator('.access-suite-api-token-drawer')
    await expect(drawer.locator('.field-error, [role=alert]')).toHaveCount(0)
    await expect(drawer.locator('.access-matrix-heads-row')).not.toContainText(/resource/i)
    const footer = await drawer.locator('.access-token-form-footer').boundingBox()
    const content = await drawer.locator('.drawer__content').boundingBox()
    expect(footer?.x).toBe(content?.x)
    expect(footer?.width).toBe(content?.width)
    await tokenName.click()
    await page.getByLabel('Description', { exact: true }).fill('Browser test description')
    await expect(page.getByRole('region', { name: 'Role permissions' })).toBeVisible()
    await expect(page.getByRole('checkbox', { name: /^Private projects: read$/i })).toHaveCount(0)
    await page
      .locator('input[name="access-suite-api-token-name"]')
      .fill('Production browser acceptance token')
    await page.getByRole('checkbox', { name: 'Projects: read', exact: true }).click()

    const issueResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname.endsWith('/api/api-tokens/issue')
    )
    await page.getByRole('button', { name: 'Create API token' }).last().click()
    const issueResponse = await issueResponsePromise
    expect(issueResponse.status()).toBe(200)
    const issued = (await issueResponse.json()) as {
      doc: { id: string | number }
      token: string
    }
    const tokenId = String(issued.doc.id)
    const secret = issued.token
    expect(secret.length).toBeGreaterThan(32)
    await expect(page.getByRole('heading', { name: 'API token created' })).toBeVisible()
    await expect(page.getByText(secret, { exact: true })).toBeVisible()

    const persisted = await pool.query(
      'SELECT token_digest, permissions, description FROM api_tokens WHERE id = $1',
      [tokenId]
    )
    expect(persisted.rows).toHaveLength(1)
    expect(persisted.rows[0]?.description).toBe('Browser test description')
    expect(typeof persisted.rows[0]?.token_digest).toBe('string')
    expect(persisted.rows[0]?.token_digest !== secret).toBe(true)
    expect(persisted.rows[0]?.permissions?.collections?.projects?.read).toBe(true)

    const deniedGrant = await page.request.patch(
      `${accessSuiteE2eBaseUrl}/api/api-tokens/${tokenId}`,
      {
        data: {
          permissions: {
            collections: { projects: { read: true }, 'private-projects': { read: true } },
          },
        },
      }
    )
    expect(deniedGrant.status()).toBe(403)
    expect(await deniedGrant.text()).toContain(
      'Cannot delegate API token permissions for a resource with conditional host access'
    )

    await page.getByRole('button', { name: 'Done' }).click()
    await expect(page).toHaveURL(new RegExp(`/collections/api-tokens/${tokenId}$`))
    await expect(page.getByText(secret, { exact: true })).toHaveCount(0)
    const authorized = await machine.get('/api/projects?limit=1', {
      headers: { authorization: `Bearer ${secret}` },
    })
    expect(authorized.status()).toBe(200)
    const deniedAdminOperation = await machine.post('/api/roles', {
      headers: { authorization: `Bearer ${secret}` },
      data: {
        name: 'API Token must not become Super Admin',
        permissions: { collections: {}, globals: {}, register: {} },
      },
    })
    expect(deniedAdminOperation.status()).toBeGreaterThanOrEqual(400)

    // Simulate an existing token persisted before the eligibility rule covered referenced blocks.
    await pool.query('UPDATE api_tokens SET permissions = $1 WHERE id = $2', [
      { collections: { projects: { read: true }, 'private-projects': { read: true } } },
      tokenId,
    ])
    const removedGrant = await page.request.patch(
      `${accessSuiteE2eBaseUrl}/api/api-tokens/${tokenId}`,
      {
        data: { permissions: { collections: { projects: { read: true } } } },
      }
    )
    expect(removedGrant.status()).toBe(200)
    const updated = await pool.query('SELECT permissions FROM api_tokens WHERE id = $1', [tokenId])
    expect(updated.rows[0]?.permissions.collections).toEqual({ projects: { read: true } })

    const rotate = page.getByRole('button', { name: 'Rotate', exact: true })
    await rotate.click()
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await rotate.click()
    const rotation = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname.endsWith('/api/api-tokens/issue')
    )
    await page.getByRole('button', { name: 'Rotate token', exact: true }).click()
    const replacement = await rotation
    expect(replacement.status()).toBe(200)
    const rotated = await replacement.json()
    expect(rotated.token !== secret && rotated.token.length > 32).toBe(true)
    await expect(page.getByRole('heading', { name: 'API token rotated' })).toBeVisible()
    expect((await page.locator('code[data-private]').textContent()) === rotated.token).toBe(true)
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(page).toHaveURL(new RegExp(`/collections/api-tokens/${rotated.doc.id}$`))
    await expect(page.locator('code[data-private]')).toHaveCount(0)
    const old = await machine.get('/api/projects?limit=1', {
      headers: { authorization: `Bearer ${secret}` },
    })
    expect(old.status()).toBeGreaterThanOrEqual(400)
    const active = await machine.get('/api/projects?limit=1', {
      headers: { authorization: `Bearer ${rotated.token}` },
    })
    expect(active.status()).toBe(200)

    await page.getByRole('button', { name: 'Revoke token' }).first().click()
    const revokeResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname.endsWith(`/api/api-tokens/${rotated.doc.id}`)
    )
    await page.getByRole('button', { name: 'Revoke token' }).last().click()
    const revokeResponse = await revokeResponsePromise
    expect(revokeResponse.status()).toBe(200)
    await expect(page.getByRole('button', { name: 'Revoke token' })).toHaveCount(0)
    await expect(page.locator('#field-name')).not.toBeEditable()
    await expect(page.locator('textarea[name="description"]')).not.toBeEditable()
    const revoked = await pool.query('SELECT revoked_at FROM api_tokens WHERE id = $1', [
      rotated.doc.id,
    ])
    expect(revoked.rows[0]?.revoked_at).toBeTruthy()
    const denied = await machine.get('/api/projects?limit=1', {
      headers: { authorization: `Bearer ${rotated.token}` },
    })
    expect(denied.status()).toBeGreaterThanOrEqual(400)
  } finally {
    await machine.dispose()
    await pool.end()
  }
})
