import type { AdminViewServerProps } from 'payload'
import { loadAccountOverviewContext } from '../../services/load-account-overview-context'
import { AccountAdminTemplate } from '../account-admin-template'
import { generateAccountTabMetadata } from '../account-generate-metadata'
import { AccountPageFrame } from '../account-page-frame'
import { AccountOverviewPanel } from '../components/account-overview-panel'
import { AccountOverviewSidebar } from '../components/account-overview-sidebar'

/** Next.js metadata export, consumed by the route segment. @public */
export const generateMetadata = generateAccountTabMetadata('overview')

export async function AccountView(props: AdminViewServerProps) {
  const { data, languageOptions, passwordChange } = await loadAccountOverviewContext(props)
  return (
    <AccountAdminTemplate {...props}>
      <AccountPageFrame
        active='overview'
        sidebar={
          <AccountOverviewSidebar
            data={data}
            languageOptions={languageOptions}
            passwordChange={passwordChange}
          />
        }
      >
        <div className='field-type'>
          <AccountOverviewPanel data={data} />
        </div>
      </AccountPageFrame>
    </AccountAdminTemplate>
  )
}
