import { describe, expect, test } from 'bun:test'
import { provisioningOperationId } from '../../src/core/identity/provisioning-id'

describe('Gate E — idempotency formulas', () => {
  test('retry keys are deterministic and explicit IDs use a separate namespace', () => {
    const key = provisioningOperationId('key', 'same-value')
    expect(key).toBe(provisioningOperationId('key', 'same-value'))
    expect(key).not.toBe(provisioningOperationId('id', 'same-value'))
    expect(key).not.toBe(provisioningOperationId('key', 'other-value'))
  })
})
