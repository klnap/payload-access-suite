import { describe, expect, test } from 'bun:test'
import { SESSION_ENDED_PATH, SIGN_OUT_PATH } from './auth-view-paths'

describe('Access Suite auth view paths', () => {
  test('use non-stock segments so Payload oneSegmentMeta does not map to Unauthorized', () => {
    expect(SIGN_OUT_PATH).toBe('/sign-out')
    expect(SESSION_ENDED_PATH).toBe('/session-ended')
  })
})
