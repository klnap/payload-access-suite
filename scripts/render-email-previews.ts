import { mkdir, writeFile } from 'node:fs/promises'
import type { Payload } from 'payload'
import { LOGIN_OTP_EXPIRES_MINUTES } from '../src/modules/auth/methods/email-and-password/config/login-otp.config'
import type { AccessSuiteConfig } from '../src/plugin/config/types'
import {
  renderInvitationEmail,
  renderLoginOtpEmail,
  renderResetPasswordEmail,
  renderSetPasswordEmail,
} from '../src/plugin/email/render-transactional-emails'
import type { EmailKind } from '../src/shared/email/types'

const outputDirectory = new URL('../emails-out/', import.meta.url)
const serverURL = 'http://localhost:4102'
const previewPayload = {
  config: {
    serverURL,
    routes: { admin: '/admin' },
    admin: { meta: { title: 'Example Workspace' } },
    localization: { defaultLocale: 'en', locales: ['en'] },
    i18n: { fallbackLanguage: 'en', translations: {} },
  },
} as Payload

const customLogo = {
  src: '/fixtures/example-workspace.svg',
  srcDark: '/fixtures/example-workspace-dark.svg',
  alt: 'Example Workspace',
  width: 156,
  height: 40,
}

const brands = [
  { id: 'default', options: {} },
  {
    id: 'custom',
    options: {
      brandName: 'Example Workspace',
      logo: customLogo,
      theme: () => ({
        primaryActionColor: '#3156D8',
        footer: { line: 'Example footer supplied by the host.' },
      }),
    },
  },
  {
    id: 'long-name',
    options: {
      brandName: 'Example Workspace for Research and Global Operations',
    },
  },
] as const

async function writeMessage(
  kind: EmailKind,
  locale: string,
  brandId: string,
  options: AccessSuiteConfig
) {
  const base = {
    payload: previewPayload,
    options,
    to: 'recipient@example.test',
    appName: 'Example Workspace',
  }
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
  const message =
    kind === 'invitation'
      ? await renderInvitationEmail({
          ...base,
          inviteUrl: `${serverURL}/admin/invite/accept#token=synthetic-preview`,
          expiresAt,
        })
      : kind === 'login-otp'
        ? await renderLoginOtpEmail({
            ...base,
            otp: '004271',
            expiresInMinutes: LOGIN_OTP_EXPIRES_MINUTES,
          })
        : kind === 'reset-password'
          ? await renderResetPasswordEmail({
              ...base,
              resetUrl: `${serverURL}/admin/reset-password#token=synthetic-preview`,
              expiresAt,
            })
          : await renderSetPasswordEmail({
              ...base,
              setPasswordUrl: `${serverURL}/admin/set-password#token=synthetic-preview`,
              expiresAt,
            })
  const relativeDirectory = `${kind}/${locale}/${brandId}`
  const directory = new URL(`${relativeDirectory}/`, outputDirectory)
  await mkdir(directory, { recursive: true })
  await Promise.all([
    writeFile(new URL('index.html', directory), message.html),
    writeFile(new URL('message.txt', directory), message.text),
  ])
  return relativeDirectory
}

await mkdir(new URL('fixtures/', outputDirectory), { recursive: true })
await Promise.all([
  writeFile(
    new URL('fixtures/example-workspace.svg', outputDirectory),
    '<svg xmlns="http://www.w3.org/2000/svg" width="156" height="40" viewBox="0 0 156 40"><text x="0" y="27" font-family="Arial,sans-serif" font-size="14" font-weight="600" fill="#171717">Example Workspace</text></svg>'
  ),
  writeFile(
    new URL('fixtures/example-workspace-dark.svg', outputDirectory),
    '<svg xmlns="http://www.w3.org/2000/svg" width="156" height="40" viewBox="0 0 156 40"><text x="0" y="27" font-family="Arial,sans-serif" font-size="14" font-weight="600" fill="#ffffff">Example Workspace</text></svg>'
  ),
])

const paths: string[] = []
const kinds: EmailKind[] = ['invitation', 'login-otp', 'reset-password', 'set-password']
for (const locale of ['en']) {
  for (const brand of brands) {
    const options: AccessSuiteConfig = {
      secret: 'synthetic-preview-secret-not-used-for-authentication',
      email: {
        locale: { defaultLocale: locale },
        ...brand.options,
      },
    }
    for (const kind of kinds) paths.push(await writeMessage(kind, locale, brand.id, options))
  }
}

const links = paths
  .map((path) => `<li><a href="./${path}/">${path.replaceAll('/', ' · ')}</a></li>`)
  .join('\n')
await writeFile(
  new URL('index.html', outputDirectory),
  `<!doctype html><html lang="en"><meta charset="utf-8"><title>Access Suite email previews</title><body><h1>Synthetic Access Suite email previews</h1><ul>${links}</ul></body></html>`
)

console.log(
  `Rendered ${paths.length} HTML and text preview pairs to packages/payload-access-suite/emails-out.`
)
