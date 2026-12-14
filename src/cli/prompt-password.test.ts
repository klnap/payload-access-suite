import { describe, expect, test } from 'bun:test'
import { EventEmitter } from 'node:events'
import { PromptInterruptedError, promptHiddenPassword } from './prompt-password'

describe('hidden password prompt', () => {
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    test(`restores terminal mode when interrupted by ${signal}`, async () => {
      const input = Object.assign(new EventEmitter(), {
        isTTY: true,
        isRaw: false,
        setRawMode(mode: boolean) {
          this.isRaw = mode
        },
        resume() {},
        setEncoding() {},
      })
      const writes: string[] = []
      const output = {
        isTTY: true,
        write(value: string) {
          writes.push(value)
        },
      }
      const signals = new EventEmitter()
      const pending = promptHiddenPassword('SuperAdmin password: ', {
        input: input as never,
        output: output as never,
        signalSource: signals as never,
      })

      expect(input.isRaw).toBe(true)
      signals.emit(signal)

      await expect(pending).rejects.toMatchObject({
        message: `Interrupted by ${signal}`,
        exitCode: signal === 'SIGINT' ? 130 : 143,
      })
      expect(input.isRaw).toBe(false)
      expect(input.listenerCount('data')).toBe(0)
      expect(signals.listenerCount(signal)).toBe(0)
      expect(writes).toEqual(['SuperAdmin password: ', '\n'])
    })
  }

  test('maps Ctrl+C to the standard SIGINT exit code', async () => {
    const input = Object.assign(new EventEmitter(), {
      isTTY: true,
      isRaw: false,
      setRawMode(mode: boolean) {
        this.isRaw = mode
      },
      resume() {},
      setEncoding() {},
    })
    const output = { isTTY: true, write() {} }
    const signals = new EventEmitter()
    const pending = promptHiddenPassword('SuperAdmin password: ', {
      input: input as never,
      output: output as never,
      signalSource: signals as never,
    })
    input.emit('data', '\u0003')

    const error = await pending.catch((cause: unknown) => cause)
    expect(error).toBeInstanceOf(PromptInterruptedError)
    expect((error as PromptInterruptedError).exitCode).toBe(130)
    expect(input.isRaw).toBe(false)
    expect(signals.listenerCount('SIGINT')).toBe(0)
    expect(signals.listenerCount('SIGTERM')).toBe(0)
  })
})
