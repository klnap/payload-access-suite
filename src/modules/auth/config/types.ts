/** Options for the required email/password authentication method. */
export type EmailAndPasswordOptions = {
  /** Require a six-digit email code after password verification. Defaults to false. */
  otp?: boolean
}

/** Current human authentication method. Email/password is mandatory and always enabled. */
export type AuthOptions = {
  /** Customize email/password authentication without an enable switch. */
  emailAndPassword?: EmailAndPasswordOptions
}
