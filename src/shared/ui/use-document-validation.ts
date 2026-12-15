import { useForm, useFormFields, useFormSubmitted } from '@payloadcms/ui'
import { useEffect, useRef } from 'react'

// Payload's document form owns the toast and invalid styling. Its TextInput
// does not set aria-invalid, and its FieldError also renders a static tooltip.
export function useDocumentValidation() {
  const { formRef } = useForm()
  const focused = useRef(false)
  const submitted = useFormSubmitted()
  const invalid = useFormFields(([fields]) =>
    Object.keys(fields)
      .filter((path) => fields[path]?.valid === false)
      .join('\n')
  )
  useEffect(() => {
    const form = formRef.current
    if (!form || !submitted || !invalid) {
      focused.current = false
      return
    }
    const controls: HTMLElement[] = []
    for (const path of invalid.split('\n')) {
      const field = form.querySelector<HTMLElement>(
        `[name="${CSS.escape(path)}"], #field-${CSS.escape(path.replaceAll('.', '__'))}`
      )
      if (!field) continue
      field.setAttribute('aria-invalid', 'true')
      controls.push(field)
    }
    form.classList.add('access-document-invalid')
    if (!focused.current) controls[0]?.focus()
    focused.current = true
    return () => {
      form.classList.remove('access-document-invalid')
      for (const field of controls) field.removeAttribute('aria-invalid')
    }
  }, [formRef, invalid, submitted])
}
