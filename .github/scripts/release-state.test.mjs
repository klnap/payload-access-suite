import assert from 'node:assert/strict'
import test from 'node:test'
import { releaseState } from './release-state.mjs'

const dist = { integrity: 'expected' }
const metadata = {
  name: '@klnap/payload-access-suite',
  'dist-tags': { latest: '1.9.0' },
  versions: { '0.0.0-stage': {}, '1.9.0': { dist } },
}

test('allow a new stable version or resume the exact published archive', () => {
  assert.equal(releaseState(metadata, '1.10.0', 'new'), 'publish')
  assert.equal(releaseState(metadata, '1.9.0', 'expected'), 'verify')
})

test('reject conflicts, malformed metadata, prereleases and rollback', () => {
  assert.throws(() => releaseState(metadata, '1.9.0', 'different'))
  for (const version of ['1.8.9', '2.0.0-rc.1', '01.10.0']) {
    assert.throws(() => releaseState(metadata, version, 'new'))
  }
  for (const invalid of [null, {}, { ...metadata, versions: {} }, { ...metadata, name: 'other' }]) {
    assert.throws(() => releaseState(invalid, '2.0.0', 'new'))
  }
  const ahead = { ...metadata, versions: { ...metadata.versions, '2.0.0': { dist } } }
  assert.throws(() => releaseState(ahead, '1.10.0', 'new'))
  assert.throws(() => releaseState(ahead, '2.0.0', 'expected'))
})
