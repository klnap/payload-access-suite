import { describe, expect, test } from 'bun:test'
import { createInvitationsCollection } from './invitations.collection'

function findField(
  fields: unknown[] | undefined,
  name: string
): Record<string, unknown> | undefined {
  for (const candidate of fields ?? []) {
    if (!candidate || typeof candidate !== 'object') continue
    const field = candidate as Record<string, unknown>
    if (field.name === name) return field
    if (Array.isArray(field.fields)) {
      const nested = findField(field.fields, name)
      if (nested) return nested
    }
  }
  return undefined
}

describe('Invitations collection list columns', () => {
  test('defaultColumns + picker hides persistence guts', () => {
    const invitations = createInvitationsCollection()
    const email = findField(invitations.fields, 'email')
    const status = findField(invitations.fields, 'status')
    const persistenceFields = [
      'userId',
      'authorizedRoleIds',
      'version',
      'activeUserId',
      'terminalReason',
    ]

    expect(invitations.admin?.defaultColumns).toEqual([
      'email',
      'firstName',
      'lastName',
      'status',
      'expiresAt',
      'updatedAt',
    ])
    expect(email?.admin).not.toMatchObject({ disableListColumn: true, disableListFilter: true })
    expect(status?.admin).not.toMatchObject({ disableListColumn: true, disableListFilter: true })
    for (const name of persistenceFields) {
      const field = findField(invitations.fields, name)
      expect(field?.admin).toMatchObject({
        hidden: true,
        readOnly: true,
        disableListColumn: true,
        disableListFilter: true,
      })
    }
  })
})
