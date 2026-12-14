import type { ListQuery, Where } from 'payload'

export function usersWithRoleWhere(roleId: string): Where {
  return {
    roles: {
      contains: roleId,
    },
  }
}

export function roleUsersListQuery(roleId: string, query?: ListQuery): ListQuery {
  const base = query ?? {}
  const roleWhere = usersWithRoleWhere(roleId)
  const existing = base.where

  if (!existing || Object.keys(existing).length === 0) {
    return { ...base, where: roleWhere }
  }

  return {
    ...base,
    where: {
      and: [existing, roleWhere],
    },
  }
}
