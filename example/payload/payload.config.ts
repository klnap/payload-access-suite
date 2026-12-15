import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { accessSuite, definePermissionModel } from '@klnap/payload-access-suite'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { nodemailerAdapter } from '@payloadcms/email-nodemailer'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { en } from '@payloadcms/translations/languages/en'
import { buildConfig } from 'payload'
import sharp from 'sharp'
import { Articles } from './src/collections/Articles.ts'
import { Categories } from './src/collections/Categories.ts'
import { Media } from './src/collections/Media.ts'
import { Projects } from './src/collections/Projects.ts'
import { Users } from './src/collections/Users.ts'
import { Homepage } from './src/globals/Homepage.ts'
import { SiteSettings } from './src/globals/SiteSettings.ts'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const localEnv = Object.fromEntries(
  readFileSync(path.resolve(dirname, '.env'), 'utf8')
    .split(/\r?\n/)
    .flatMap((line) => {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
      return match ? [[match[1], match[2].replace(/^['"]|['"]$/g, '')]] : []
    })
)
const setting = (key: string) => process.env[key] ?? localEnv[key]
const databaseURL =
  setting('DATABASE_URL') ??
  `postgres://pas_playground:${encodeURIComponent(setting('PAS_PLAYGROUND_DB_PASSWORD') ?? '')}@127.0.0.1:${setting('PAS_PLAYGROUND_DB_PORT') ?? '55434'}/pas_playground`
const database = new URL(databaseURL)
if (
  !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) ||
  database.pathname !== '/pas_playground' ||
  database.username !== 'pas_playground' ||
  database.port !== (setting('PAS_PLAYGROUND_DB_PORT') ?? '55434')
) {
  throw new Error('Playground database must be the dedicated local pas_playground database.')
}
const payloadSecret = setting('PAYLOAD_SECRET')
const authSecret = setting('BETTER_AUTH_SECRET')
if (!payloadSecret || payloadSecret.length < 32 || !authSecret || authSecret.length < 32) {
  throw new Error('Run bun dev once to initialize the local Payload and Better Auth secrets.')
}

export default buildConfig({
  serverURL: process.env.SERVER_URL ?? 'http://localhost:3010',
  secret: payloadSecret,
  email: nodemailerAdapter({
    defaultFromAddress: 'dev@example.test',
    defaultFromName: 'Access Suite Development',
    skipVerify: true,
    transportOptions: { host: '127.0.0.1', port: 1025, secure: false },
  }),
  routes: { admin: '/admin', api: '/api' },
  admin: {
    user: 'users',
    importMap: {
      baseDir: dirname,
      importMapFile: path.resolve(dirname, 'src/app/importMap.js'),
    },
  },
  collections: [Users, Articles, Categories, Projects, Media],
  globals: [Homepage, SiteSettings],
  editor: lexicalEditor(),
  localization: {
    locales: [
      { code: 'en', label: 'English' },
      { code: 'pl', label: 'Polish' },
    ],
    defaultLocale: 'en',
    fallback: true,
  },
  // Admin UI defaults to English. Content fields remain localized in English and Polish.
  i18n: { supportedLanguages: { en } },
  db: postgresAdapter({
    idType: 'uuid',
    pool: { connectionString: databaseURL, connectionTimeoutMillis: 5000 },
    push: true,
    migrationDir: path.resolve(dirname, 'migrations'),
    generateSchemaOutputFile: path.resolve(dirname, 'payload-drizzle-schema.ts'),
  }),
  typescript: { outputFile: path.resolve(dirname, 'payload-types.ts'), autoGenerate: true },
  sharp,
  plugins: [
    accessSuite({
      secret: authSecret,
      auth: {
        emailAndPassword: {
          otp: !(
            process.env.NODE_ENV === 'development' && process.env.PAS_PLAYGROUND_SKIP_OTP === '1'
          ),
        },
      },
      permissions: {
        models: [
          definePermissionModel({
            id: 'editorial-calendar',
            label: 'Editorial calendar',
            category: 'content',
            ops: ['read', 'update'],
            fields: [
              { path: 'schedule', label: 'Schedule' },
              { path: 'internalNotes', label: 'Internal notes', ops: ['read', 'update'] },
            ],
          }),
        ],
        matrix: {
          categories: [
            { id: 'content', title: 'Content' },
            { id: 'projects', title: 'Projects' },
            { id: 'assets', title: 'Assets' },
            { id: 'settings', title: 'Settings' },
            { id: 'access', title: 'Access' },
          ],
          resources: {
            articles: {
              category: 'settings',
              title: 'Article resource',
            },
            projects: { category: 'assets', title: { en: 'Project resource' } },
            media: { category: 'assets', title: 'Media library' },
            homepage: { category: 'settings' },
          },
        },
      },
    }),
  ],
})
