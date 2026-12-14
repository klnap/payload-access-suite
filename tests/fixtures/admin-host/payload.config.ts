import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { accessSuite, getAccessSuite } from '@klnap/payload-access-suite'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { nodemailerAdapter } from '@payloadcms/email-nodemailer'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { type Block, buildConfig, type CollectionConfig } from 'payload'

const dirname = path.dirname(fileURLToPath(import.meta.url))

const Users: CollectionConfig = {
  slug: 'users',
  auth: true,
  // Application-owned profile fields: native Payload, including a required field with a default.
  // PAS_FIXTURE_MINIMAL_USERS=1 builds the same host without any application field.
  fields:
    process.env.PAS_FIXTURE_MINIMAL_USERS === '1'
      ? []
      : [
          { name: 'jobTitle', type: 'text', required: true, defaultValue: 'Qualification Team' },
          { name: 'department', type: 'select', options: ['operations', 'editorial'] },
          // An administrator cannot supply this one: it must not be offered in the invitation drawer.
          { name: 'internalNote', type: 'text', access: { create: () => false } },
        ],
}

const Projects: CollectionConfig = {
  slug: 'projects',
  admin: { useAsTitle: 'title' },
  fields: [{ name: 'title', type: 'text', required: true }],
}

const Redirects: CollectionConfig = {
  slug: 'redirects',
  admin: { useAsTitle: 'title' },
  fields: [{ name: 'title', type: 'text', required: true }],
}

const PrivateProjectDetails: Block = {
  slug: 'private-project-details',
  fields: [
    { name: 'summary', type: 'text' },
    { name: 'notes', type: 'text', access: { read: () => false } },
  ],
}

const PrivateProjects: CollectionConfig = {
  slug: 'private-projects',
  hooks: {
    afterChange: [
      ({ doc, req }) => {
        getAccessSuite(req.payload)
        return doc
      },
    ],
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'details', type: 'blocks', blocks: [], blockReferences: ['private-project-details'] },
  ],
}

export default buildConfig({
  secret: process.env.PAYLOAD_SECRET!,
  email: nodemailerAdapter({
    defaultFromAddress: 'test@example.test',
    defaultFromName: 'Access Suite Qualification',
    transportOptions: {
      host: '127.0.0.1',
      port: Number(process.env.PAS_TEST_SMTP_PORT),
      secure: false,
    },
  }),
  serverURL: process.env.SERVER_URL ?? 'http://localhost:8010',
  routes: { admin: process.env.PAS_FIXTURE_ADMIN_ROUTE || '/', api: '/api' },
  admin: {
    user: 'users',
    avatar: { Component: './components/FixtureAvatar#FixtureAvatar' },
    components: {
      beforeLogin: ['./components/FixtureLoginHeader#FixtureLoginHeader'],
      beforeDashboard: ['./components/FixtureAdminMarker#FixtureAdminMarker'],
      providers: ['./components/FixtureProvider#FixtureProvider'],
      graphics: { Logo: './components/FixtureLogo#FixtureLogo' },
      views: {
        fixtureHelp: {
          Component: './components/FixtureHelp#FixtureHelp',
          exact: true,
          path: '/fixture-help',
          meta: { title: 'Fixture help' },
        },
      },
    },
    importMap: {
      baseDir: dirname,
      importMapFile: path.resolve(dirname, 'app/importMap.js'),
    },
  },
  onInit: (payload) => {
    getAccessSuite(payload)
  },
  collections: [Users, Projects, Redirects, PrivateProjects],
  blocks: [PrivateProjectDetails],
  editor: lexicalEditor(),
  db: postgresAdapter({
    ...(process.env.PAS_TEST_UUID === '1' ? { idType: 'uuid' } : {}),
    pool: { connectionString: process.env.DATABASE_URL! },
  }),
  plugins: [
    (config) => ({
      ...config,
      custom: { ...config.custom, fixtureHostPlugin: true },
    }),
    accessSuite({
      auth: { emailAndPassword: { otp: true } },
      apiTokens: true,
      admin: {
        footer: {
          items: [
            {
              id: 'fixture-theme',
              label: 'Fixture theme',
              type: 'link',
              href: '/fixture-help',
              icon: 'life-buoy',
            },
            {
              id: 'fixture-support',
              label: 'Open support',
              type: 'action',
              Component: './components/FixtureSupportAction#FixtureSupportAction',
            },
          ],
        },
      },
    }),
  ],
  typescript: { outputFile: path.resolve(dirname, 'payload-types.ts') },
})
