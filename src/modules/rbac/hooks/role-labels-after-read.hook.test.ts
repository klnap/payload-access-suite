import { describe, expect, test } from 'bun:test'
import { roleLabelsAfterRead } from './role-labels-after-read.hook'

describe('roleLabelsAfterRead', () => {
  test('populated role objects → joined names', async () => {
    const label = await roleLabelsAfterRead({
      data: {
        roles: [
          { id: '1', name: 'Editor' },
          { id: '2', name: 'Super Admin', pasSystemRole: 'super-admin' },
        ],
      },
      req: {} as never,
    } as never)
    expect(label).toBe('Editor, Super Admin')
  })

  test('empty roles → em dash', async () => {
    const label = await roleLabelsAfterRead({
      data: { roles: [] },
      req: {} as never,
    } as never)
    expect(label).toBe('—')
  })

  test('id list → finds names via payload.find', async () => {
    const find = async () => ({
      docs: [
        { id: 'a', name: 'Editor' },
        { id: 'b', name: 'Viewer' },
      ],
    })
    const label = await roleLabelsAfterRead({
      data: { roles: ['a', 'b'] },
      req: { payload: { find } },
    } as never)
    expect(label).toBe('Editor, Viewer')
  })

  test('unknown id falls back to id string', async () => {
    const find = async () => ({ docs: [{ id: 'a', name: 'Editor' }] })
    const label = await roleLabelsAfterRead({
      data: { roles: ['a', 'missing'] },
      req: { payload: { find } },
    } as never)
    expect(label).toBe('Editor, missing')
  })
})
