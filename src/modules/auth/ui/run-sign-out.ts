import { postAuthJson } from '../../../shared/http/json-fetch'
import { ACCESS_SUITE_AUTH_ROUTES } from '../../../shared/paths/auth-routes'

/** Better Auth session sign-out; safe when already logged out. */
export async function runSignOut(): Promise<void> {
  await postAuthJson(ACCESS_SUITE_AUTH_ROUTES.session.signOut, {})
}
