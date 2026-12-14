import { resolve } from 'node:path'
import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'

const config: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: [
    'payload',
    '@payloadcms/db-postgres',
    '@payloadcms/drizzle',
    'pg',
    'pg-pool',
  ],
  transpilePackages: ['@klnap/payload-access-suite'],
  turbopack: { root: resolve(process.cwd(), '../..') },
}

export default withPayload(config)
