/** The password can be changed only when the account signs in with email and a password. */
export function canChangeAccountPassword(args: {
  emailAndPassword: boolean
  hasPassword: boolean
}): boolean {
  return args.emailAndPassword && args.hasPassword
}
