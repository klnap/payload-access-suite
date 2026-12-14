'use client'

import { TextInput } from '@payloadcms/ui'
import type { ChangeEvent } from 'react'

const noopChange = (_e: ChangeEvent<HTMLInputElement>) => undefined

/** Payload's native text input, read-only, for the Account overview's identity values. */
export function ReadOnlyTextInput({ path, value }: { path: string; value: string }) {
  return (
    <div className='relative w-full [&_.field-type.text]:m-0'>
      <TextInput onChange={noopChange} path={path} readOnly value={value} />
    </div>
  )
}
