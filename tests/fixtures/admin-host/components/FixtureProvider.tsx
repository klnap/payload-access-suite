'use client'

import { Modal, useModal } from '@payloadcms/ui'
import type { ReactNode } from 'react'

const SUPPORT_MODAL = 'fixture-support-modal'

function FixtureSupportOverlay() {
  const { closeModal } = useModal()

  return (
    <Modal
      aria-labelledby='fixture-support-title'
      focusTrapOptions={{ setReturnFocus: '.access-user-footer-trigger' }}
      slug={SUPPORT_MODAL}
      trapFocus
    >
      <section data-testid='fixture-support-overlay'>
        <h2 id='fixture-support-title'>Support panel</h2>
        <button onClick={() => closeModal(SUPPORT_MODAL)} type='button'>
          Close support
        </button>
      </section>
    </Modal>
  )
}

export function FixtureProvider({ children }: { children: ReactNode }) {
  return (
    <>
      <span data-testid='fixture-provider' hidden />
      {children}
      <FixtureSupportOverlay />
    </>
  )
}
