import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { SUPER_ADMIN_ROLE_NAME } from '../core/rbac/is-super-admin-role'
import { bootstrapSuperAdmin } from '../modules/bootstrap/services/bootstrap-super-admin'
import { ensureSuperAdminRole } from '../modules/bootstrap/services/ensure-super-admin-role'
import { hasSuperAdmin } from '../modules/bootstrap/services/has-super-admin'
import { allowEmailLessMaintenance } from '../shared/email/delivery/deliver-payload-email'
import {
  CREATE_SUPER_ADMIN_PASSWORD_ARGV_MESSAGE,
  CREATE_SUPER_ADMIN_PASSWORD_REQUIRED_MESSAGE,
  CREATE_SUPER_ADMIN_PASSWORD_TTY_MESSAGE,
  promptHiddenPassword,
} from './prompt-password'
import { resolvePayloadConfigPath } from './resolve-payload-config-path'

export type CreateSuperAdminCommandOptions = {
  config?: string
  email?: string
  /** Rejected when set — never accept password via argv. */
  password?: string
  firstName?: string
  lastName?: string
  /** JSON file of application-owned users fields. */
  dataFile?: string
  /** Injectable for tests. */
  promptPassword?: (label: string) => Promise<string>
  isTty?: boolean
}

async function readDataFile(path: string): Promise<Record<string, unknown>> {
  let parsed: unknown
  try {
    parsed = JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    // Never echo the parser's message: it quotes the offending part of the file.
    throw new Error(
      error instanceof SyntaxError
        ? '--data-file is not valid JSON'
        : '--data-file could not be read'
    )
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('--data-file must contain a JSON object of users fields')
  }
  return parsed as Record<string, unknown>
}

/** Resolve a Super Admin password without putting credentials in process arguments or output. */
export async function resolveCreateSuperAdminPassword(input: {
  promptPassword: (label: string) => Promise<string>
  isTty: boolean
}): Promise<string> {
  if (!input.isTty) {
    throw new Error(CREATE_SUPER_ADMIN_PASSWORD_TTY_MESSAGE)
  }

  const first = (await input.promptPassword('Super Admin password: ')).trim()
  if (!first) throw new Error(CREATE_SUPER_ADMIN_PASSWORD_REQUIRED_MESSAGE)

  const second = (await input.promptPassword('Confirm password: ')).trim()
  if (first !== second) {
    throw new Error('Passwords do not match')
  }
  return first
}

/** Exit code for process. Sets PAS_BOOTSTRAP for production bootstrap gate. */
export async function runCreateSuperAdminCommand(
  options: CreateSuperAdminCommandOptions
): Promise<number> {
  if (options.password !== undefined) {
    throw new Error(CREATE_SUPER_ADMIN_PASSWORD_ARGV_MESSAGE)
  }

  const email = options.email?.trim()
  if (email && (!options.firstName?.trim() || !options.lastName?.trim())) {
    throw new Error('create-super-admin needs --first-name and --last-name with --email')
  }
  if (options.dataFile && !email) throw new Error('--data-file requires --email')
  const data = options.dataFile ? await readDataFile(options.dataFile) : undefined
  const password = email
    ? await resolveCreateSuperAdminPassword({
        promptPassword: options.promptPassword ?? promptHiddenPassword,
        isTty: options.isTty ?? Boolean(process.stdin.isTTY && process.stdout.isTTY),
      })
    : undefined

  process.env.PAS_BOOTSTRAP = '1'

  const configPath = resolvePayloadConfigPath(options.config)
  const { getPayload } = await import('payload')
  const mod = await import(pathToFileURL(configPath).href)
  const config = await mod.default
  allowEmailLessMaintenance(config)
  const payload = await getPayload({ config })

  if (email) {
    if (!password) throw new Error(CREATE_SUPER_ADMIN_PASSWORD_REQUIRED_MESSAGE)
    if (await hasSuperAdmin(payload)) {
      console.log('Super Admin already exists — noop')
      return 0
    }

    const result = await bootstrapSuperAdmin(payload, {
      email,
      password,
      firstName: options.firstName ?? '',
      lastName: options.lastName ?? '',
      ...(data ? { data } : {}),
    })
    console.log(`${SUPER_ADMIN_ROLE_NAME}: role=${result.roleId} user=${result.userId} (${email})`)
    if (result.credentialReused) {
      console.log(
        'Resumed an incomplete bootstrap; the existing password credential was verified and kept.'
      )
    }
    return 0
  }

  const role = await ensureSuperAdminRole(payload)
  const action = role.created ? 'created' : 'exists'
  console.log(`${SUPER_ADMIN_ROLE_NAME}: ${action} id=${role.id}`)
  if (!(await hasSuperAdmin(payload))) {
    console.warn(
      'Role exists but no user assigned — pass --email from an interactive terminal to create the Super Admin user'
    )
  }
  return 0
}
