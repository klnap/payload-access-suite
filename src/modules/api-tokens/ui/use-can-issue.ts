'use client'

import { collectionGrant } from '../../../core/permissions/grants'
import { API_TOKENS_COLLECTION_SLUG } from '../../../core/rbac/principals'
import { useCallerCeiling } from '../../rbac/ui/index'

// Payload's generic create permission is intentionally disabled outside the issue endpoint.
export function useCanIssue() {
  const ceiling = useCallerCeiling()
  return (
    ceiling === 'super-admin' ||
    Boolean(ceiling && collectionGrant(ceiling, API_TOKENS_COLLECTION_SLUG, 'create'))
  )
}
