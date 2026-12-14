import { describe, expect, spyOn, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runSignOut } from './run-sign-out'

describe('LogoutClient sign-out contract', () => {
  test('uses shared Better Auth sign-out helper, not Payload users logout', () => {
    const path = join(
      import.meta.dir,
      '../../../../src/modules/auth/ui/components/logout-client.tsx'
    )
    const src = readFileSync(path, 'utf8')
    expect(src).toContain('runSignOut')
    expect(src).not.toMatch(/postAuthJson\(['"`]\/users\/logout/)
  })
})

describe('runSignOut', () => {
  test('posts to Better Auth sign-out route with the current session cookie', async () => {
    const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ success: true }))
    try {
      await runSignOut()
      expect(fetch).toHaveBeenCalledWith(
        '/api/access-suite/auth/sign-out',
        expect.objectContaining({ method: 'POST', credentials: 'include' })
      )
    } finally {
      fetch.mockRestore()
    }
  })

  test('reports a failed sign-out so the caller cannot claim success', async () => {
    const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ message: 'Service unavailable' }, { status: 503 })
    )
    try {
      await expect(runSignOut()).rejects.toMatchObject({ status: 503 })
    } finally {
      fetch.mockRestore()
    }
  })
})
