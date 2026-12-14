import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter'

/** Acceptance runs must execute every selected journey: a skipped test fails the run. */
// biome-ignore lint/style/noDefaultExport: Playwright loads custom reporters through their default export.
export default class FailOnSkipsReporter implements Reporter {
  private skipped: string[] = []

  onTestEnd(test: TestCase, result: TestResult) {
    if (result.status === 'skipped') this.skipped.push(test.titlePath().slice(1).join(' › '))
  }

  async onEnd(): Promise<{ status: FullResult['status'] } | undefined> {
    if (!this.skipped.length) return undefined
    console.error(
      `Skipped tests are not allowed in an acceptance run:\n  ${this.skipped.join('\n  ')}`
    )
    return { status: 'failed' }
  }
}
