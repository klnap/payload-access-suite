import { describe, expect, test } from 'bun:test'
import { generateAccountTabMetadata } from './account-generate-metadata'

const view = (titleSuffix?: string) =>
  ({
    initPageResult: {
      req: {
        i18n: { t: (key: string) => `T(${key})` },
        payload: { config: { admin: { meta: { titleSuffix } } } },
      },
    },
  }) as never

describe('Account tab document title', () => {
  test('separates the title from the configured suffix with a space, as Payload does', async () => {
    const { title } = await generateAccountTabMetadata('overview')(view('- My CMS'))
    expect(title.endsWith(' - My CMS')).toBe(true)
  })

  test('is the bare title without a suffix', async () => {
    const { title } = await generateAccountTabMetadata('overview')(view(undefined))
    expect(title.startsWith('T(')).toBe(true)
    expect(title.includes('My CMS')).toBe(false)
  })
})
