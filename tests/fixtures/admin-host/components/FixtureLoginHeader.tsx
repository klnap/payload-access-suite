import { GuestPage } from '@klnap/payload-access-suite/rsc'

/** Exercises the documented server-rendered guest-page customization slot. */
export function FixtureLoginHeader() {
  return (
    <GuestPage>
      <GuestPage.Header>
        <GuestPage.Title>Fixture login</GuestPage.Title>
      </GuestPage.Header>
    </GuestPage>
  )
}
