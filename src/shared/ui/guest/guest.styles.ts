/** Guest page structure hooks shared by every unauthenticated Access Suite view. */
export const guestPage = 'access-guest-page'

/** Title + optional description grouped as one intro block. */
export const guestPageHeader = 'access-guest-page__header'

/** One title size for every guest view. */
export const guestPageTitle = 'access-guest-page__title'

/** One description style for every guest view; sits under the title inside `GuestPage.Header`. */
export const guestPageDescription = 'access-guest-page__description'

/** Payload-native login hooks with a stable Access Suite customization hook. */
export const guestLayoutRoot = 'login access-guest-login'

/** Centers the logo and complete workflow as one scroll-safe content block. */
export const guestLayoutContent = 'access-guest-content'

/** Payload-native brand slot. */
export const guestLayoutLogo = 'login__brand'

export function guestClassName(base: string, className?: string) {
  return className ? `${base} ${className}` : base
}
