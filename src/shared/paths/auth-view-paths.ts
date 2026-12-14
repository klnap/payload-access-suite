/**
 * Admin auth view paths (avoid Payload stock `oneSegmentMeta` keys `logout` / `logout-inactivity`).
 * Configured via the Access Suite plugin (`admin.routes` + `components.views`). Use `/sign-out` and `/session-ended` only.
 */
export const SIGN_OUT_PATH = '/sign-out' as const
export const SESSION_ENDED_PATH = '/session-ended' as const
