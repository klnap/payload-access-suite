import type { Payload, SanitizedConfig } from 'payload'

type EmailPayload = {
  to: string
  subject: string
  html: string
  text?: string
}

const maintenanceConfigs = new WeakSet<SanitizedConfig>()

/** The Access Suite CLI initializes Payload for maintenance without serving authentication. */
export function allowEmailLessMaintenance(config: SanitizedConfig): void {
  maintenanceConfigs.add(config)
}

function usesNativeConsoleEmail(payload: Payload): boolean {
  // Payload only creates its native console adapter when the host omitted config.email.
  return !payload.config.email && payload.email?.name === 'console'
}

export function assertLoginOtpCanBeDelivered(payload: Payload, loginOtp: boolean): void {
  if (
    loginOtp &&
    usesNativeConsoleEmail(payload) &&
    process.env.NEXT_PHASE !== 'phase-production-build' &&
    !maintenanceConfigs.has(payload.config)
  ) {
    throw new Error(
      'payload-access-suite: login OTP requires an email adapter in the Payload config. Configure one or set auth.emailAndPassword.otp to false.'
    )
  }
}

/** Delegate to Payload and keep provider diagnostics out of Access Suite responses and logs. */
export async function deliverPayloadEmail(payload: Payload, message: EmailPayload): Promise<void> {
  if (usesNativeConsoleEmail(payload)) {
    throw new Error(
      'payload-access-suite: email unavailable. Configure an email adapter in the Payload config.'
    )
  }
  try {
    await payload.sendEmail(message)
  } catch {
    payload.logger.warn(
      'payload-access-suite: email delivery failed; check the configured Payload email adapter and transport'
    )
    throw new Error(
      'payload-access-suite: email delivery failed. Check the Payload email adapter and transport.'
    )
  }
}
