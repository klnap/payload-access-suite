import type { AdminViewServerProps } from 'payload'
import { loadAccountOverviewContext } from '../../modules/account/index'
import {
  AccountAdminTemplate,
  AccountOverviewSidebar,
  AccountPageFrame,
  generateAccountTabMetadata,
  requireAccountUser,
} from '../../modules/account/ui/index'
import type { SessionView } from '../../modules/sessions/index'
import { SessionsPanel } from '../../modules/sessions/ui/index'
import { getAccessSuite } from '../../payload/context/access-suite-surface'

function requestHeaders(init?: HeadersInit): Headers {
  if (init instanceof Headers) return init
  return new Headers(init ?? undefined)
}

/** Next.js metadata export, consumed by the route segment. @public */
export const generateMetadata = generateAccountTabMetadata('sessions')

export async function SessionsView(props: AdminViewServerProps) {
  const user = requireAccountUser(props)
  const { data, languageOptions, passwordChange } = await loadAccountOverviewContext(props)
  let sessions: SessionView[] = []
  let loadError = false
  try {
    sessions = await getAccessSuite(props.payload).sessions.list({
      targetUserId: String(user.id),
      headers: requestHeaders(props.initPageResult?.req?.headers),
    })
  } catch {
    loadError = true
  }

  return (
    <AccountAdminTemplate {...props}>
      <AccountPageFrame
        active='sessions'
        sidebar={
          <AccountOverviewSidebar
            data={data}
            languageOptions={languageOptions}
            passwordChange={passwordChange}
          />
        }
      >
        <div className='field-type'>
          <SessionsPanel
            embedded
            loadError={loadError}
            sessions={sessions}
            targetUserId={String(user.id)}
          />
        </div>
      </AccountPageFrame>
    </AccountAdminTemplate>
  )
}
