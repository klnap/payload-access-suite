import type { CollectionConfig } from 'payload'
import { i18n } from '../../shared/i18n/i18n-label'

/** Edit + API document tabs (no versions) for Access Suite-owned collections. */
export function mergeOwnedCollectionEditViews(
  admin: CollectionConfig['admin']
): CollectionConfig['admin'] {
  const prevViews = admin?.components?.views ?? {}
  const prevEdit = prevViews.edit ?? {}

  return {
    ...admin,
    hideAPIURL: false,
    components: {
      ...(admin?.components ?? {}),
      views: {
        ...prevViews,
        edit: {
          ...prevEdit,
          default: {
            ...(typeof prevEdit === 'object' && prevEdit && 'default' in prevEdit
              ? prevEdit.default
              : undefined),
            tab: {
              label: i18n('accessSuite:rbac:documentTabEdit'),
              order: 100,
            },
          },
          api: {
            ...(typeof prevEdit === 'object' && prevEdit && 'api' in prevEdit
              ? prevEdit.api
              : undefined),
            tab: {
              label: i18n('accessSuite:rbac:documentTabApi'),
              order: 200,
            },
          },
        },
      },
    },
  } as CollectionConfig['admin']
}
