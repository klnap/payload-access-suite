import { describe, expect, mock, test } from 'bun:test'
import type { ReactElement } from 'react'
import { MatrixRow, shouldToggleMatrixRow } from './matrix-grid'

function targetThatMatches(selector: string | null) {
  return {
    closest: (query: string) =>
      selector && query.split(',').some((candidate) => candidate.trim() === selector)
        ? ({} as Element)
        : null,
  }
}

describe('shouldToggleMatrixRow', () => {
  test('toggles on the row surface and chevron', () => {
    expect(shouldToggleMatrixRow(targetThatMatches(null))).toBe(true)
    expect(shouldToggleMatrixRow(targetThatMatches('.access-matrix-tree-toggle'))).toBe(true)
  })

  test('does not toggle when a permission or bulk checkbox is clicked', () => {
    expect(shouldToggleMatrixRow(targetThatMatches('input'))).toBe(false)
    expect(shouldToggleMatrixRow(targetThatMatches('[role="checkbox"]'))).toBe(false)
    expect(shouldToggleMatrixRow(targetThatMatches('label'))).toBe(false)
  })

  test('does not toggle for other interactive controls', () => {
    expect(shouldToggleMatrixRow(targetThatMatches('button'))).toBe(false)
    expect(shouldToggleMatrixRow(targetThatMatches('a'))).toBe(false)
  })
})

describe('MatrixRow expansion interaction', () => {
  function clickRow(target: string | null) {
    const onToggleExpand = mock(() => {})
    const row = MatrixRow({
      opsCount: 1,
      onToggleExpand,
      children: 'row',
    }) as ReactElement<{ onClick?: (event: unknown) => void }>
    const stopPropagation = mock(() => {})
    const event = {
      target: targetThatMatches(target),
      stopPropagation,
    }

    row.props.onClick?.(event)
    return { onToggleExpand, stopPropagation }
  }

  test('toggles the label or row surface once and stops propagation', () => {
    const { onToggleExpand, stopPropagation } = clickRow(null)
    expect(onToggleExpand).toHaveBeenCalledTimes(1)
    expect(stopPropagation).toHaveBeenCalledTimes(1)
  })

  test('routes chevron activation through the shared handler exactly once', () => {
    const { onToggleExpand } = clickRow('.access-matrix-tree-toggle')
    expect(onToggleExpand).toHaveBeenCalledTimes(1)
  })

  test('leaves bulk and permission checkboxes to their own action', () => {
    expect(clickRow('input').onToggleExpand).not.toHaveBeenCalled()
    expect(clickRow('[role="checkbox"]').onToggleExpand).not.toHaveBeenCalled()
  })
})
