import { runCreateSuperAdminCommand } from './create-super-admin-command'
import { flagString, parseCliArgs } from './parse-args'

const HELP = `@klnap/payload-access-suite — host CLI

Usage:
  payload-access-suite create-super-admin [--email <addr> --first-name <name> --last-name <name>]
                                    [--data-file <path>] [--config <path>]

  create-super-admin   Ensure Super Admin role, or create the first Super Admin user when --email is set and no Super Admin exists.
                Never pass --password (shell history / process list). Super Admin user creation requires
                a TTY and a password entered at the hidden prompt; passwords are never printed.
                --data-file names a JSON file of the host's own users fields, for a host whose
                users collection has required fields.

Environment:
  PAYLOAD_CONFIG_PATH   Path to payload.config (optional if ./src/payload.config.ts exists)
  PAS_BOOTSTRAP  Set automatically by this CLI for production bootstrap.

Examples:
  payload-access-suite create-super-admin --email admin@example.com --first-name Jane --last-name Doe
  PAYLOAD_CONFIG_PATH=./src/payload.config.ts payload-access-suite create-super-admin --email admin@example.com --first-name Jane --last-name Doe
`

export async function runCli(argv: string[]): Promise<number> {
  const parsed = parseCliArgs(argv)
  const cmd = parsed.command ?? 'help'

  if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log(HELP.trim())
    return 0
  }

  if (cmd === 'create-super-admin') {
    return runCreateSuperAdminCommand({
      config: flagString(parsed.flags, 'config'),
      email: flagString(parsed.flags, 'email'),
      // Any `--password`, bare or with a value (`--password x`, `--password=x`), is refused by the command.
      password: [...parsed.flags.keys()].some((key) => key.split('=')[0] === 'password')
        ? ''
        : undefined,
      firstName: flagString(parsed.flags, 'first-name'),
      lastName: flagString(parsed.flags, 'last-name'),
      dataFile: flagString(parsed.flags, 'data-file'),
    })
  }

  console.error(`Unknown command: ${cmd}\n`)
  console.log(HELP.trim())
  return 1
}
