const assert = require('node:assert/strict');
const { test } = require('node:test');
const { verifyResults } = require('../../smoke-contract');

const spec = { version: 1, scenarios: [
  { id: 'startup', outcome: 'App starts', android: 'required', ios: 'required' },
  { id: 'chapter', outcome: 'Chapter renders', android: 'required', ios: 'pending' }
] };

test('requires every implemented scenario and reports pending scenarios', () => {
  assert.deepEqual(verifyResults(spec, 'ios', '    EZRA_SMOKE_PASS startup\n'), {
    passed: ['startup'], pending: ['chapter']
  });
  assert.throws(() => verifyResults(spec, 'android', 'EZRA_SMOKE_PASS startup'), /Missing required android results: chapter/);
  assert.throws(() => verifyResults(spec, 'ios', 'EZRA_SMOKE_PASS startup', true), /Pending ios scenarios: chapter/);
});

test('rejects unknown, duplicate, pending and malformed results', () => {
  assert.throws(() => verifyResults(spec, 'ios', 'EZRA_SMOKE_PASS other'), /Unknown smoke result/);
  assert.throws(() => verifyResults(spec, 'ios', 'EZRA_SMOKE_PASS startup\nEZRA_SMOKE_PASS startup'), /Duplicate smoke result/);
  assert.throws(() => verifyResults(spec, 'ios', 'EZRA_SMOKE_PASS chapter'), /pending scenario/);
  assert.throws(() => verifyResults({ version: 1, scenarios: [spec.scenarios[0], spec.scenarios[0]] }, 'ios', ''), /Invalid smoke scenario/);
  assert.throws(() => verifyResults({ version: 1, scenarios: [{ outcome: 'missing ID', android: 'required', ios: 'required' }] }, 'ios', ''), /Invalid smoke scenario/);
  assert.throws(() => verifyResults({ version: 1, scenarios: [{ ...spec.scenarios[0], android: 'typo' }] }, 'ios', ''), /Invalid smoke scenario/);
});