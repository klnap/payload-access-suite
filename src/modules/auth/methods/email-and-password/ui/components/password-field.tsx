'use client'

import { Button } from '@payloadcms/ui'
import { type ComponentProps, type ReactNode, useState } from 'react'

import {
  IconPasswordHidden,
  IconPasswordVisible,
} from '../../../../ui/components/password-reveal-icons'

type SlotProps = ComponentProps<'div'>

/** Relative wrapper for a password input with a trailing reveal control. */
function PasswordInputSlot({ className, children, ...props }: SlotProps) {
  return (
    <div
      className={
        className ? `access-password-input-slot ${className}` : 'access-password-input-slot'
      }
      {...props}
    >
      {children}
    </div>
  )
}

type RevealProps = Omit<ComponentProps<typeof Button>, 'className'> & {
  'aria-pressed'?: boolean
  children: ReactNode
  className?: string
}

function PasswordRevealButton({ className, children, ...props }: RevealProps) {
  return (
    <Button
      buttonStyle='none'
      className={className ? `access-password-reveal ${className}` : 'access-password-reveal'}
      extraButtonProps={{ 'aria-pressed': props['aria-pressed'] }}
      margin={false}
      size='small'
      type='button'
      {...props}
    >
      {children}
    </Button>
  )
}

type PasswordFieldProps = {
  id: string
  name: string
  label: string
  autoComplete: 'current-password' | 'new-password'
  revealShow: string
  revealHide: string
  /** Rendered beside the label (e.g. a "Forgot password?" link). */
  labelAside?: ReactNode
  /** Helper text shown 8px under the input. */
  helper?: string
}

/** Labelled password input with reveal toggle; shared by login, reset and set-password. */
export function PasswordField({
  id,
  name,
  label,
  autoComplete,
  revealShow,
  revealHide,
  labelAside,
  helper,
}: PasswordFieldProps) {
  const [shown, setShown] = useState(false)
  const [focused, setFocused] = useState(false)
  const helperVisible = Boolean(helper && focused)
  const helperId = helperVisible ? `${id}-helper` : undefined
  const describedBy = helperId
  const labelEl = (
    <label className='field-label' htmlFor={id}>
      {label}
    </label>
  )

  return (
    <div className='field-type password'>
      {labelAside ? (
        <div className='access-guest-field-head'>
          {labelEl}
          {labelAside}
        </div>
      ) : (
        labelEl
      )}
      <div className='field-type__wrap'>
        <PasswordInputSlot>
          <input
            aria-describedby={describedBy}
            autoComplete={autoComplete}
            id={id}
            name={name}
            onBlur={() => setFocused(false)}
            onFocus={() => setFocused(true)}
            required
            type={shown ? 'text' : 'password'}
          />
          <PasswordRevealButton
            aria-label={shown ? revealHide : revealShow}
            aria-pressed={shown}
            onClick={() => setShown((v) => !v)}
          >
            {shown ? <IconPasswordVisible /> : <IconPasswordHidden />}
          </PasswordRevealButton>
        </PasswordInputSlot>
      </div>
      {helperVisible ? (
        <p className='access-guest-helper' id={helperId}>
          {helper}
        </p>
      ) : null}
    </div>
  )
}
