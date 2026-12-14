/** Invitation capability options. Object presence enables invitations; expiry uses seconds. */
export type InvitationOptions = {
  /** Invitation token lifetime; defaults to 86400 seconds. */
  expiresIn?: number
}

export type InvitationAcceptanceResult =
  | { status: true; userId: string | number; generatedPassword?: string }
  | { error: 'invalid_password'; message: string }
  | {
      error:
        | 'invalid_invite'
        | 'invalid_token'
        | 'credential_failed'
        | 'provisioning_failed'
        | 'conflict'
    }
