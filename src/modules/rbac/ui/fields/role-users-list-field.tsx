'use client'

import {
  Button,
  DefaultListView,
  Drawer,
  ListDrawerContextProvider,
  ListQueryProvider,
  Spinner,
  useConfig,
  useDocumentInfo,
  useDrawerSlug,
  useFormFields,
  useListQuery,
  useModal,
  useServerFunctions,
  useTranslation,
} from '@payloadcms/ui'
import type { ListQuery, Where } from 'payload'
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import { useAccessSuiteTranslation } from '../../../../shared/i18n/use-access-suite-translation'
import { roleUsersListQuery, usersWithRoleWhere } from './role-users-list-shared'

const RoleUsersFilterContext = createContext<Where | undefined>(undefined)

/** Role identity action and its native Payload drawer with the role-filtered users list. */
export function RoleUsersListField() {
  const { id } = useDocumentInfo()
  const roleId = id != null ? String(id) : null

  return <RoleUsersListFieldContent key={roleId ?? 'unsaved'} roleId={roleId} />
}

function RoleUsersListFieldContent({ roleId }: { roleId: string | null }) {
  const { t } = useAccessSuiteTranslation()
  const { t: tGeneral } = useTranslation()
  const { docPermissions } = useDocumentInfo()
  const { modalState, openModal } = useModal()
  const drawerSlug = useDrawerSlug('access-role-users')
  const triggerRef = useRef<HTMLButtonElement>(null)
  const drawerOpen = Boolean(modalState[drawerSlug]?.isOpen)
  const wasDrawerOpen = useRef(false)
  // The modal returns focus to the trigger on close; blur it so the focus style does not linger.
  useEffect(() => {
    if (wasDrawerOpen.current && !drawerOpen) triggerRef.current?.blur()
    wasDrawerOpen.current = drawerOpen
  }, [drawerOpen])
  const usersCount = useFormFields(([fields]) => {
    const value = fields.users?.value
    return typeof value === 'number' ? value : null
  })
  // An unsaved role cannot have members; present its known count instead of a loading state.
  const displayedUsersCount = roleId === null ? 0 : usersCount
  const roleName = useFormFields(([fields]) => {
    const value = fields.name?.value
    return typeof value === 'string' ? value.trim() : ''
  })
  const drawerTitle = roleName || roleId || ''
  const { serverFunction } = useServerFunctions()
  const { config } = useConfig()
  const usersSlug = config.admin.user

  const [listView, setListView] = useState<ReactNode>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const hasLoaded = useRef(false)

  const loadList = useCallback(
    async (query?: ListQuery) => {
      if (!roleId || !docPermissions?.read || loading) return

      setLoading(true)
      setLoadError(false)
      try {
        const result = await serverFunction({
          name: 'render-list',
          args: {
            collectionSlug: usersSlug,
            disableBulkDelete: true,
            disableBulkEdit: true,
            disableQueryPresets: true,
            drawerSlug,
            enableRowSelections: true,
            overrideEntityVisibility: true,
            query: roleUsersListQuery(roleId, query),
          },
        })
        const list = (result as { List?: ReactNode } | null)?.List ?? null
        if (!list) throw new Error('Payload render-list returned no list')
        setListView(list)
        hasLoaded.current = true
      } catch {
        setLoadError(true)
      } finally {
        setLoading(false)
      }
    },
    [docPermissions?.read, drawerSlug, loading, roleId, serverFunction, usersSlug]
  )

  const onQueryChange = useCallback(
    (query: ListQuery) => {
      void loadList(query)
    },
    [loadList]
  )

  const refresh = useCallback(async () => {
    await loadList()
  }, [loadList])

  const canViewUsers = Boolean(roleId && docPermissions?.read && usersCount !== null)
  const openUsers = () => {
    if (!canViewUsers) return
    openModal(drawerSlug)
    if (usersCount !== 0 && !hasLoaded.current && !loading) void loadList()
  }

  return (
    <>
      <Button
        aria-label={
          displayedUsersCount === null
            ? t('accessSuite:rbac:roleUsersCountLoading')
            : t('accessSuite:rbac:roleUsersButton', { count: displayedUsersCount })
        }
        buttonStyle='primary'
        className='access-role-users-action__button'
        disabled={!canViewUsers}
        ref={triggerRef}
        margin={false}
        onClick={openUsers}
        type='button'
      >
        {displayedUsersCount === null
          ? t('accessSuite:rbac:roleUsersCountLoading')
          : t('accessSuite:rbac:roleUsersButton', { count: displayedUsersCount })}
      </Button>
      <Drawer className='access-role-users-drawer' slug={drawerSlug} title={drawerTitle}>
        <div aria-busy={loading} className='access-role-users-drawer__body'>
          <h2 className='access-role-users-drawer__title'>{drawerTitle}</h2>
          {usersCount === 0 ? (
            <div className='no-results'>
              <h3>{tGeneral('general:noResultsFound')}</h3>
              <p>{t('accessSuite:rbac:roleUsersEmptyDescription')}</p>
            </div>
          ) : loading && !listView ? (
            <div aria-live='polite' className='access-role-users-drawer__loading' role='status'>
              <span className='sr-only'>{t('accessSuite:rbac:roleUsersLoading')}</span>
              <Spinner loadingText={null} />
            </div>
          ) : loadError ? (
            <div className='access-role-users-drawer__error'>
              <p role='alert'>{t('accessSuite:rbac:roleUsersLoadFailed')}</p>
              <Button buttonStyle='secondary' disabled={loading} onClick={refresh} type='button'>
                {t('accessSuite:rbac:roleUsersRetry')}
              </Button>
            </div>
          ) : listView ? (
            <RoleUsersFilterContext.Provider
              value={roleId ? usersWithRoleWhere(roleId) : undefined}
            >
              <ListDrawerContextProvider
                allowCreate={false}
                drawerSlug={drawerSlug}
                enabledCollections={[usersSlug]}
                onQueryChange={onQueryChange}
                refresh={refresh}
                selectedOption={{
                  label: t('accessSuite:rbac:collectionUserPlural'),
                  value: usersSlug,
                }}
              >
                {listView}
              </ListDrawerContextProvider>
            </RoleUsersFilterContext.Provider>
          ) : null}
        </div>
      </Drawer>
    </>
  )
}

/** Retains Payload's native list while separating drawer scope from editable filters. */
export function RoleUsersDrawerListView(props: ComponentProps<typeof DefaultListView>) {
  const roleFilter = useContext(RoleUsersFilterContext)
  const listQuery = useListQuery()

  if (!roleFilter) return <DefaultListView {...props} />

  return (
    <ListQueryProvider
      baseFilter={roleFilter}
      collectionSlug={props.collectionSlug}
      data={listQuery.data}
      modifySearchParams={false}
      orderableFieldName={listQuery.orderableFieldName}
      query={listQuery.query}
    >
      <DefaultListView {...props} />
    </ListQueryProvider>
  )
}
