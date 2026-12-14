import { describe, expect, test } from 'bun:test'
import { flagString, parseCliArgs } from './parse-args'

describe('parseCliArgs', () => {
  test('parses create-super-admin with flags', () => {
    const parsed = parseCliArgs([
      'node',
      'payload-access-suite',
      'create-super-admin',
      '--email',
      'a@b.c',
      '--config',
      './cfg.ts',
    ])
    expect(parsed.command).toBe('create-super-admin')
    expect(flagString(parsed.flags, 'email')).toBe('a@b.c')
    expect(flagString(parsed.flags, 'config')).toBe('./cfg.ts')
  })
})
