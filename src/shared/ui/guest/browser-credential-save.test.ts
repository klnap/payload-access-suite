import { afterEach, describe, expect, it } from 'bun:test'
import { offerBrowserPasswordSave } from './browser-credential-save'

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')

afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
  else Reflect.deleteProperty(globalThis, 'window')
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
  else Reflect.deleteProperty(globalThis, 'navigator')
})

describe('offerBrowserPasswordSave', () => {
  it('does not wait for the browser credential prompt', () => {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { PasswordCredential: class PasswordCredential {} },
    })
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { credentials: { store: () => new Promise(() => {}) } },
    })

    expect(offerBrowserPasswordSave('user@example.test', 'generated-password')).toBeUndefined()
  })
})
