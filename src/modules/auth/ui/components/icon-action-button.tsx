'use client'

import { Button } from '@payloadcms/ui'
import type { ComponentProps, ReactNode } from 'react'

type Props = Omit<ComponentProps<typeof Button>, 'className'> & {
  children: ReactNode
  className?: string
}

/** Compact icon-only control beside credential fields (copy, reveal, etc.). */
export function IconActionButton({ className, children, ...props }: Props) {
  return (
    <Button
      buttonStyle='none'
      className={className ? `access-auth-icon-action ${className}` : 'access-auth-icon-action'}
      margin={false}
      size='small'
      type='button'
      {...props}
    >
      {children}
    </Button>
  )
}
