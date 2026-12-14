#!/usr/bin/env node
import { runCli } from '../dist/cli/main.js'
import { PromptInterruptedError } from '../dist/cli/prompt-password.js'

runCli(process.argv)
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(err instanceof PromptInterruptedError ? err.exitCode : 1)
  })
