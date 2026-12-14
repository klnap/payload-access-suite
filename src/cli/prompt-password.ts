import { stdin as input, stdout as output } from 'node:process'

type PromptSignal = 'SIGINT' | 'SIGTERM'
type PromptSignalSource = {
  once: (signal: PromptSignal, listener: () => void) => unknown
  off: (signal: PromptSignal, listener: () => void) => unknown
}

export class PromptInterruptedError extends Error {
  constructor(readonly signal: PromptSignal) {
    super(`Interrupted by ${signal}`)
    this.name = 'PromptInterruptedError'
  }

  get exitCode(): 130 | 143 {
    return this.signal === 'SIGINT' ? 130 : 143
  }
}

type PromptOptions = {
  input?: typeof input
  output?: typeof output
  signalSource?: PromptSignalSource
}

/**
 * Hidden TTY password prompt (no echo). Super Admin creation checks for a TTY before calling it.
 */
export async function promptHiddenPassword(
  label: string,
  options: PromptOptions = {}
): Promise<string> {
  const promptInput = options.input ?? input
  const promptOutput = options.output ?? output
  const signalSource = options.signalSource ?? process
  if (!promptInput.isTTY || !promptOutput.isTTY) {
    return ''
  }

  return new Promise((resolve, reject) => {
    const wasRaw = promptInput.isRaw
    promptInput.setRawMode(true)
    promptInput.resume()
    promptInput.setEncoding('utf8')
    promptOutput.write(label)

    let value = ''
    let settled = false

    const cleanup = () => {
      if (settled) return false
      settled = true
      promptInput.off('data', onData)
      signalSource.off('SIGINT', onSigint)
      signalSource.off('SIGTERM', onSigterm)
      promptInput.setRawMode(wasRaw ?? false)
      promptOutput.write('\n')
      return true
    }

    const interrupt = (signal: PromptSignal) => {
      if (!cleanup()) return
      reject(new PromptInterruptedError(signal))
    }
    const onSigint = () => interrupt('SIGINT')
    const onSigterm = () => interrupt('SIGTERM')

    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\n' || char === '\r' || char === '\u0004') {
          if (cleanup()) resolve(value)
          return
        }
        if (char === '\u0003') {
          if (cleanup()) reject(new PromptInterruptedError('SIGINT'))
          return
        }
        if (char === '\u007f' || char === '\b') {
          value = value.slice(0, -1)
          continue
        }
        // Ignore other control chars
        if (char < ' ') continue
        value += char
      }
    }

    signalSource.once('SIGINT', onSigint)
    signalSource.once('SIGTERM', onSigterm)
    promptInput.on('data', onData)
  })
}

export const CREATE_SUPER_ADMIN_PASSWORD_ARGV_MESSAGE =
  'Do not pass --password (appears in shell history / process list). Run create-super-admin in an interactive terminal and enter the password when prompted.'

export const CREATE_SUPER_ADMIN_PASSWORD_TTY_MESSAGE =
  'Creating a Super Admin user requires an interactive terminal so the password is not written to logs. Run this command in a TTY and enter the password when prompted.'

export const CREATE_SUPER_ADMIN_PASSWORD_REQUIRED_MESSAGE =
  'An Super Admin password is required. Enter it at the hidden prompt; the CLI does not generate or print passwords.'
