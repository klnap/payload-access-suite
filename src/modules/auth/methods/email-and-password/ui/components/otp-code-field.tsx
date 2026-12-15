'use client'

import { OTPField } from '@base-ui/react/otp-field'
import { useEffect, useRef } from 'react'
import { LOGIN_OTP_LENGTH } from '../../config/login-otp.config'

type Props = {
  /** Screen-reader label only (no visible caption). */
  codeAriaLabel: string
  /** Id of the visible label for the code group. */
  labelledBy: string
  digitAriaLabel: (current: number, total: number) => string
  disabled?: boolean
  invalid: boolean
  value: string
  onValueChange: (value: string) => void
}

const cellClass = 'access-otp-code-field__cell'

export function OtpCodeField({
  codeAriaLabel,
  labelledBy,
  digitAriaLabel,
  disabled,
  invalid,
  value,
  onValueChange,
}: Props) {
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!disabled) first.current?.focus()
  }, [disabled])

  return (
    <div className='access-otp-code-field'>
      <OTPField.Root
        aria-labelledby={labelledBy}
        autoComplete='one-time-code'
        className='access-otp-code-field__grid'
        disabled={disabled}
        id='otp'
        inputMode='numeric'
        length={LOGIN_OTP_LENGTH}
        onValueChange={onValueChange}
        style={{
          gridTemplateColumns: `repeat(${LOGIN_OTP_LENGTH}, minmax(0, 1fr))`,
        }}
        value={value}
      >
        {Array.from({ length: LOGIN_OTP_LENGTH }, (_, index) => (
          <OTPField.Input
            aria-label={
              index === 0 ? undefined : digitAriaLabel(index + 1, LOGIN_OTP_LENGTH) || codeAriaLabel
            }
            aria-labelledby={index === 0 ? labelledBy : undefined}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? 'access-otp-error' : undefined}
            ref={index === 0 ? first : undefined}
            className={cellClass}
            key={index}
          />
        ))}
      </OTPField.Root>
    </div>
  )
}
