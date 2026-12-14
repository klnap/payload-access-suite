'use client'

import { FooterMenuItem } from '@klnap/payload-access-suite/client'
import { useModal } from '@payloadcms/ui'

const SUPPORT_MODAL = 'fixture-support-modal'

export function FixtureSupportAction({ label }: { label: string }) {
  const { openModal } = useModal()

  return <FooterMenuItem label={label} onSelect={() => openModal(SUPPORT_MODAL)} />
}
