import { describe, expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { getLoginViewLabels } from '../hooks/get-login-labels'
import { LoginForm } from './login-form'

const props = {
  adminRoute: '/admin',
  emailAndPassword: true,
  labels: getLoginViewLabels((key) => key),
  loginOtp: true,
  redirectTo: '/admin',
}

describe('LoginForm server rendering', () => {
  test('renders native credential validation without an initial error', () => {
    const html = renderToStaticMarkup(createElement(LoginForm, props))
    expect(html).toContain('<form')
    expect(html).toMatch(/<input[^>]*\brequired=""[^>]*\bname="email"/)
    expect(html).toMatch(/<input[^>]*\brequired=""[^>]*\bname="password"/)
    expect(html).toContain('type="email"')
    expect(html).toContain('type="submit"')
    expect(html).not.toContain(props.labels.unauthorized)
    expect(html).not.toContain('data-sonner-toaster')
  })

  test('renders pending OTP controls without an initial error', () => {
    const html = renderToStaticMarkup(createElement(LoginForm, { ...props, pendingLoginOtp: true }))
    expect(html).toContain(props.labels.otpVerify)
    expect(html).not.toContain('name="password"')
    expect(html).not.toContain(props.labels.otpInvalid)
    expect(html).not.toContain('data-sonner-toaster')
  })
})
