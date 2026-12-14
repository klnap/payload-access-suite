import { describe, expect, test } from 'bun:test'
import { isValidElement } from 'react'
import type { FooterItem } from './footer/types'
import { UserFooterRsc } from './user-footer-rsc'

/**
 * Regression: the server half of the user footer must pass only plain data to its client child.
 * Functions, component references and React elements in those props caused
 * "Functions cannot be passed directly to Client Components" in authenticated admin renders.
 */

const adminUser = {
  id: 'user-1',
  email: 'admin@example.com',
  firstName: 'Admin',
  lastName: 'Tester',
}
const permissions = { canAccessAdmin: true } as Parameters<typeof UserFooterRsc>[0]['permissions']
const SupportAction = () => null
const payload = {
  config: { routes: { admin: '/' } },
  importMap: { './SupportAction#default': SupportAction },
}

function assertPlainData(value: unknown, path = 'super-admin'): void {
  if (typeof value === 'function') throw new Error(`function at ${path}`)
  if (isValidElement(value)) throw new Error(`React element at ${path}`)
  if (value === null || typeof value !== 'object') return
  for (const [key, child] of Object.entries(value)) assertPlainData(child, `${path}.${key}`)
}

function render(footerItems: readonly FooterItem[]) {
  const element = UserFooterRsc({ footerItems, payload, permissions, user: adminUser })
  if (!element || !isValidElement(element)) throw new Error('expected a footer element')
  return element as { props: Record<string, unknown> }
}

describe('UserFooterRsc → client boundary', () => {
  test('default footer (no custom items) passes only plain data', () => {
    const element = render([])
    assertPlainData(element.props)
    expect(JSON.parse(JSON.stringify(element.props))).toEqual(element.props)
  })

  test('registered action resolves through Payload import map and passes its rendered slot', () => {
    const element = render([
      {
        id: 'support',
        type: 'action',
        label: 'Support',
        icon: 'life-buoy',
        Component: './SupportAction',
        placement: { before: 'account' },
      },
    ])
    const slots = element.props.slots as Array<Record<string, unknown>>
    expect(slots[0]).toMatchObject({
      kind: 'action',
      id: 'support',
      label: 'Support',
      icon: 'life-buoy',
    })
    expect(isValidElement(slots[0].component)).toBe(true)
    expect((slots[0].component as { type: unknown }).type).toBe(SupportAction)
    expect((slots[0].component as { props: unknown }).props).toEqual({
      id: 'support',
      label: 'Support',
      icon: 'life-buoy',
    })
    expect(slots.map((slot) => slot.kind)).toEqual(['action', 'account', 'theme'])
  })

  test('Payload component props cannot override the configured action identity', () => {
    const element = render([
      {
        id: 'support',
        type: 'action',
        label: 'Support',
        Component: {
          path: './SupportAction',
          clientProps: { id: 'wrong', label: 'Wrong label', hostOption: true },
        },
      },
    ])
    const slots = element.props.slots as Array<Record<string, unknown>>
    const component = slots.find((slot) => slot.id === 'support')?.component as {
      props: Record<string, unknown>
    }
    expect(component.props).toMatchObject({
      id: 'support',
      label: 'Support',
      hostOption: true,
    })
  })

  test('link items resolve hrefs on the server and stay plain', () => {
    const element = render([
      { id: 'docs', type: 'link', label: 'Docs', href: 'https://example.com/docs' },
    ])
    assertPlainData(element.props)
    const slots = element.props.slots as Array<Record<string, unknown>>
    expect(slots.find((slot) => slot.id === 'docs')).toMatchObject({
      kind: 'link',
      external: true,
      href: 'https://example.com/docs',
    })
  })

  test('no footer for users outside the admin shell', () => {
    expect(
      UserFooterRsc({
        footerItems: [],
        payload,
        permissions: { canAccessAdmin: false } as never,
        user: null,
      })
    ).toBeNull()
  })
})
