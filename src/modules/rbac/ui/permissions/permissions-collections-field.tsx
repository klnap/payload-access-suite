'use client'

import { useConfig, useDocumentInfo } from '@payloadcms/ui'
import { authMatrixSlugs } from '../../../../core/permissions/matrix-constants'
import { entityHasAnyOp } from '../../../../core/permissions/subset'
import { collectionMatrixFrameOps } from '../../../../core/rbac/collection-matrix-model'
import { globalMatrixFrameOps } from '../../../../core/rbac/global-matrix-model'
import { isSuperAdminRole } from '../../../../core/rbac/is-super-admin-role'
import {
  type MatrixSection,
  type RbacMatrixCategory,
  type RbacResourceOptions,
  resolveMatrixSections,
} from '../../../../core/rbac/matrix-categories'
import { readMatrixProps } from '../../../../core/rbac/matrix-config'
import type { NormalizedRbacRegisterItem } from '../../../../core/rbac/register-model'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import {
  isPayloadSystemEntity,
  type MatrixEntityLabelSource,
  pickLocalizedLabel,
} from '../../domain/matrix/matrix-entity-labels'
import { useCallerCeiling } from '../hooks/use-caller-ceiling'
import { MatrixCategory } from '../matrix/matrix-category'
import { matrixEmpty } from '../matrix/matrix-tw'
import { MatrixPermissionsFrame } from '../matrix/matrix-ui'
import { CollectionMatrixRows } from '../matrix/models-matrix'
import { PayloadPermissionsBridge } from '../matrix/payload-permissions-bridge'
import { GlobalMatrixRows } from './permissions-globals-field'
import { RegisterMatrixRows, registerItemVisible } from './permissions-register-field'

const FRAME_OP_ORDER = ['create', 'read', 'update', 'delete', 'publish'] as const

/**
 * Union of op columns: canonical order first, then custom operations in encounter order,
 * so every category shares one header and custom operations keep their column.
 */
function mergeFrameOps(...lists: readonly (readonly string[])[]): string[] {
  const out: string[] = FRAME_OP_ORDER.filter((op) => lists.some((list) => list.includes(op)))
  for (const list of lists) {
    for (const op of list) if (!out.includes(op)) out.push(op)
  }
  return out
}

/** Role → permissions field (Payload form): one matrix with every category. */
export function PermissionsCollectionsField(props: {
  readOnly?: boolean
  field?: { admin?: { custom?: unknown } }
}) {
  const { initialData } = useDocumentInfo()
  const { t } = useAccessSuiteTranslation()
  if (isSuperAdminRole(initialData)) {
    return (
      <section className='pas-system-role'>
        <strong>{t('accessSuite:rbac:systemRole')}</strong>
        <p>{t('accessSuite:rbac:systemRoleDescription')}</p>
      </section>
    )
  }
  const matrix = readMatrixProps(props.field?.admin?.custom)
  return (
    <PayloadPermissionsBridge readOnly={props.readOnly}>
      <PermissionsMatrix
        categories={matrix.categories}
        excludedResources={matrix.excludedResources}
        items={matrix.items}
        overrides={matrix.overrides}
      />
    </PayloadPermissionsBridge>
  )
}

/**
 * Shared permission matrix for Roles and API Tokens. Resources, access management, and custom
 * models are grouped into categories by `resolveMatrixSections`. Reads the permissions value from
 * the nearest PermissionsValueProvider.
 */
export function PermissionsMatrix({
  items = [],
  categories,
  excludedGlobals,
  excludedResources,
  overrides,
}: {
  items?: NormalizedRbacRegisterItem[]
  categories?: RbacMatrixCategory[]
  excludedGlobals?: readonly string[]
  /** Collection slugs the server will not accept grants for (e.g. API tokens: Access Suite management). */
  excludedResources?: readonly string[]
  /** Resolved per-resource options from the server (model metadata over permissions.matrix.resources). */
  overrides?: Record<string, RbacResourceOptions>
}) {
  const { t } = useAccessSuiteTranslation()
  const { config } = useConfig()
  const ceiling = useCallerCeiling()

  const usersSlug = config?.admin?.user ?? 'users'
  const access = authMatrixSlugs(usersSlug)
  const excluded = new Set(excludedResources ?? [])
  const excludedGlobalSlugs = new Set(excludedGlobals ?? [])
  const collectionsAll = ((config?.collections ?? []) as MatrixEntityLabelSource[]).filter(
    (c) => c.slug && !isPayloadSystemEntity(c) && !excluded.has(c.slug)
  )
  const globalsAll = ((config?.globals ?? []) as MatrixEntityLabelSource[]).filter(
    (g) => g.slug && !isPayloadSystemEntity(g) && !excludedGlobalSlugs.has(g.slug)
  )
  const modelsAll = items.filter((item) => item.id)

  const sections: MatrixSection[] = resolveMatrixSections({
    categories,
    overrides,
    collections: collectionsAll.map((c) => ({ slug: c.slug, access: access.has(c.slug) })),
    globals: globalsAll.map((g) => g.slug),
    models: modelsAll.map((m) => m.id),
  })

  const collectionBySlug = new Map(collectionsAll.map((c) => [c.slug, c]))
  const globalBySlug = new Map(globalsAll.map((g) => [g.slug, g]))
  const modelById = new Map(modelsAll.map((m) => [m.id, m]))

  // Visibility is decided after placement, so placement never depends on the caller's ceiling.
  const visibleSections = sections
    .map((section) => ({
      ...section,
      resources: section.resources.filter((resource) => {
        if (ceiling === 'super-admin') return true
        if (resource.kind === 'collection') {
          return entityHasAnyOp(ceiling?.collections?.[resource.id])
        }
        if (resource.kind === 'global') {
          return entityHasAnyOp(ceiling?.globals?.[resource.id])
        }
        const model = modelById.get(resource.id)
        return model ? registerItemVisible(ceiling, model) : false
      }),
    }))
    .filter((section) => section.resources.length > 0)

  if (visibleSections.length === 0) {
    return <p className={matrixEmpty}>{t('accessSuite:rbac:matrixNoEntities')}</p>
  }

  const visibleCollections = visibleSections.flatMap((s) =>
    s.resources
      .filter((r) => r.kind === 'collection')
      .map((r) => collectionBySlug.get(r.id))
      .filter((c): c is MatrixEntityLabelSource => Boolean(c))
  )
  const visibleGlobals = visibleSections.flatMap((s) =>
    s.resources
      .filter((r) => r.kind === 'global')
      .map((r) => globalBySlug.get(r.id))
      .filter((g): g is MatrixEntityLabelSource => Boolean(g))
  )
  const visibleModels = visibleSections.flatMap((s) =>
    s.resources
      .filter((r) => r.kind === 'model')
      .map((r) => modelById.get(r.id))
      .filter((m): m is NormalizedRbacRegisterItem => Boolean(m))
  )

  const frameOps = mergeFrameOps(
    collectionMatrixFrameOps(visibleCollections),
    globalMatrixFrameOps(visibleGlobals),
    visibleModels.flatMap((m) => m.ops)
  )

  return (
    <MatrixPermissionsFrame ops={frameOps}>
      {visibleSections.map((section, sectionIndex) => (
        <MatrixCategory
          key={section.id}
          showDivider={sectionIndex > 0}
          title={
            section.title
              ? pickLocalizedLabel(section.title)
              : t(section.titleKey as 'accessSuite:rbac:matrixSectionResources')
          }
        >
          {section.resources.map((resource) => {
            if (resource.kind === 'collection') {
              const col = collectionBySlug.get(resource.id)
              return col ? (
                <CollectionMatrixRows
                  badge={t('accessSuite:rbac:matrixBadgeCollection')}
                  ceiling={ceiling}
                  collections={[col]}
                  frameOps={frameOps}
                  key={`collection:${col.slug}`}
                  title={resource.title}
                />
              ) : null
            }
            if (resource.kind === 'global') {
              const global = globalBySlug.get(resource.id)
              return global ? (
                <GlobalMatrixRows
                  badge={t('accessSuite:rbac:matrixBadgeGlobal')}
                  ceiling={ceiling}
                  frameOps={frameOps}
                  globals={[global]}
                  key={`global:${global.slug}`}
                  title={resource.title}
                />
              ) : null
            }
            const model = modelById.get(resource.id)
            return model ? (
              <RegisterMatrixRows
                ceiling={ceiling}
                frameOps={frameOps}
                items={[model]}
                key={`model:${model.id}`}
                title={resource.title}
              />
            ) : null
          })}
        </MatrixCategory>
      ))}
    </MatrixPermissionsFrame>
  )
}
