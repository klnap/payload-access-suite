import { describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  resolveCreateSuperAdminPassword,
  runCreateSuperAdminCommand,
} from './create-super-admin-command'
import { runCli } from './main'
import {
  CREATE_SUPER_ADMIN_PASSWORD_ARGV_MESSAGE,
  CREATE_SUPER_ADMIN_PASSWORD_REQUIRED_MESSAGE,
  CREATE_SUPER_ADMIN_PASSWORD_TTY_MESSAGE,
} from './prompt-password'

describe('create-super-admin password handling', () => {
  test.each([
    ['a bare flag', ['--password']],
    ['a flag with a value', ['--password', 'SuperSecret1!']],
    ['an inline value', ['--password=SuperSecret1!']],
  ])('the CLI refuses --password given as %s', async (_label, flag) => {
    await expect(
      runCli([
        'node',
        'payload-access-suite',
        'create-super-admin',
        '--email',
        'admin@example.com',
        ...flag,
      ])
    ).rejects.toThrow(CREATE_SUPER_ADMIN_PASSWORD_ARGV_MESSAGE)
  })

  test('rejects --password before loading Payload', async () => {
    await expect(
      runCreateSuperAdminCommand({
        email: 'admin@example.com',
        password: 'SuperSecret1!',
      })
    ).rejects.toThrow(CREATE_SUPER_ADMIN_PASSWORD_ARGV_MESSAGE)
  })

  test('non-TTY SuperAdmin creation fails before Payload config loading or bootstrap enablement', async () => {
    const previousBootstrap = process.env.PAS_BOOTSTRAP
    await expect(
      runCreateSuperAdminCommand({
        email: 'admin@example.com',
        firstName: 'Admin',
        lastName: 'Super Admin',
        isTty: false,
      })
    ).rejects.toThrow(CREATE_SUPER_ADMIN_PASSWORD_TTY_MESSAGE)
    expect(process.env.PAS_BOOTSTRAP).toBe(previousBootstrap)
  })

  test('rejects non-TTY bootstrap before prompting or loading the Payload config', async () => {
    let prompted = 0
    await expect(
      resolveCreateSuperAdminPassword({
        isTty: false,
        promptPassword: async () => {
          prompted += 1
          return 'must-not-run'
        },
      })
    ).rejects.toThrow(CREATE_SUPER_ADMIN_PASSWORD_TTY_MESSAGE)
    expect(prompted).toBe(0)
  })

  test('TTY empty input is rejected without generating a password', async () => {
    const prompts: string[] = []
    await expect(
      resolveCreateSuperAdminPassword({
        isTty: true,
        promptPassword: async (label) => {
          prompts.push(label)
          return '  '
        },
      })
    ).rejects.toThrow(CREATE_SUPER_ADMIN_PASSWORD_REQUIRED_MESSAGE)
    expect(prompts).toHaveLength(1)
  })

  test('TTY matching passwords return the value', async () => {
    const answers = ['MySecurePass1!', 'MySecurePass1!']
    const password = await resolveCreateSuperAdminPassword({
      isTty: true,
      promptPassword: async () => answers.shift() ?? '',
    })
    expect(password).toBe('MySecurePass1!')
  })

  test('TTY mismatch throws', async () => {
    const answers = ['MySecurePass1!', 'OtherPass1!']
    await expect(
      resolveCreateSuperAdminPassword({
        isTty: true,
        promptPassword: async () => answers.shift() ?? '',
      })
    ).rejects.toThrow('Passwords do not match')
  })

  test('--data-file needs --email and never echoes the file when it is not valid JSON', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pas-cli-'))
    try {
      const file = join(dir, 'superAdmin.json')
      writeFileSync(file, '{"note": SECRETTOKEN999}')
      await expect(runCreateSuperAdminCommand({ dataFile: file })).rejects.toThrow(
        '--data-file requires --email'
      )
      const failure = await runCreateSuperAdminCommand({
        email: 'admin@example.com',
        firstName: 'Admin',
        lastName: 'Super Admin',
        dataFile: file,
        isTty: false,
      }).then(
        () => undefined,
        (error: Error) => error
      )
      expect(failure?.message).toBe('--data-file is not valid JSON')
      writeFileSync(file, '[1]')
      await expect(
        runCreateSuperAdminCommand({
          email: 'admin@example.com',
          firstName: 'Admin',
          lastName: 'Super Admin',
          dataFile: file,
          isTty: false,
        })
      ).rejects.toThrow('JSON object')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
