import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('./sessions-panel.tsx', import.meta.url), 'utf8')
const imports = new Bun.Transpiler({ loader: 'tsx' }).scanImports(source)

describe('SessionsPanel revocation transport', () => {
  it('uses the authenticated Access Suite endpoint instead of importing server runtime code', () => {
    expect(imports).toContainEqual({
      kind: 'import-statement',
      path: '../../../../shared/http/json-fetch',
    })
    expect(imports).toContainEqual({
      kind: 'import-statement',
      path: '../../../../shared/paths/api-paths',
    })
  })
})
