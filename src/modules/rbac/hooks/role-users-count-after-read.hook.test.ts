import { describe, expect, mock, test } from 'bun:test'
import { roleUsersCountAfterRead } from './role-users-count-after-read.hook'

function requestWith(totals: Record<string, number>) {
  const count = mock(async ({ where }: { where: { roles: { equals: string } } }) => ({
    totalDocs: totals[where.roles.equals] ?? 0,
  }))
  const req = {
    context: {},
    payload: { config: { admin: { user: 'users' } }, count },
  }
  return { req, count }
}

describe('roleUsersCountAfterRead', () => {
  test('counts users holding the role through the Local API', async () => {
    const { req, count } = requestWith({ r1: 3 })
    const value = await roleUsersCountAfterRead({ data: { id: 'r1' }, req } as never)
    expect(value).toBe(3)
    expect(count).toHaveBeenCalledWith({
      collection: 'users',
      where: { roles: { equals: 'r1' } },
      overrideAccess: true,
      req,
    })
  })

  test('caches the count per role for the request', async () => {
    const { req, count } = requestWith({ r1: 2, r2: 5 })
    await roleUsersCountAfterRead({ data: { id: 'r1' }, req } as never)
    await roleUsersCountAfterRead({ data: { id: 'r1' }, req } as never)
    expect(await roleUsersCountAfterRead({ data: { id: 'r2' }, req } as never)).toBe(5)
    expect(count).toHaveBeenCalledTimes(2)
  })

  test('role without an id counts as zero without a query', async () => {
    const { req, count } = requestWith({})
    expect(await roleUsersCountAfterRead({ data: {}, req } as never)).toBe(0)
    expect(count).not.toHaveBeenCalled()
  })
})
