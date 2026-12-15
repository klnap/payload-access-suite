import { toast } from '@payloadcms/ui'
import type { FormEvent } from 'react'

export function markInvalid(form: HTMLFormElement, name: string) {
  const input = form.elements.namedItem(name)
  if (input instanceof HTMLInputElement) {
    input.setAttribute('aria-invalid', 'true')
    input.focus()
  }
}

// The browser dispatches one invalid event per failing control, in document order.
export const formValidation = {
  onInvalid(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const input = event.target
    if (!(input instanceof HTMLInputElement)) return
    input.setAttribute('aria-invalid', 'true')
    if (event.currentTarget.querySelector(':invalid') === input) {
      input.focus()
      toast.error(input.validationMessage)
    }
  },
  onInput(event: FormEvent<HTMLFormElement>) {
    if (event.target instanceof HTMLInputElement) event.target.removeAttribute('aria-invalid')
  },
}

// Payload forwards htmlAttributes to the input, but only declares autoComplete.
export function invalidAttributes(
  error: boolean | string | undefined
): React.InputHTMLAttributes<HTMLInputElement> {
  return { 'aria-invalid': Boolean(error) }
}
