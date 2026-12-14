import type { DefaultCellComponentProps } from 'payload'
import { UserAvatarMark } from '../../../../shared/ui/user-avatar-mark'
/** Users list — initials from first and last name, or the email. */
export function UserAvatarCell({ rowData }: DefaultCellComponentProps) {
  const row = rowData as { firstName?: unknown; lastName?: unknown; email?: unknown } | null
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  return (
    <UserAvatarMark
      fallback={text(row?.email)}
      firstName={text(row?.firstName)}
      lastName={text(row?.lastName)}
      size='sm'
    />
  )
}
