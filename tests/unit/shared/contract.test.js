/* This file is part of Ezra Bible App.

   Copyright (C) 2019 - 2026 Ezra Bible App Development Team <contact@ezrabibleapp.net>

   Ezra Bible App is free software: you can redistribute it and/or modify
   it under the terms of the GNU General Public License as published by
   the Free Software Foundation, either version 2 of the License, or
   (at your option) any later version.

   Ezra Bible App is distributed in the hope that it will be useful,
   but WITHOUT ANY WARRANTY; without even the implied warranty of
   MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
   GNU General Public License for more details.

   You should have received a copy of the GNU General Public License
   along with Ezra Bible App. See the file LICENSE.
   If not, see <http://www.gnu.org/licenses/>. */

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