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

const fs = require('fs');
const path = require('path');

const spec = require('./scenarios.json');
const marker = 'EZRA_SMOKE_PASS ';

function verifyResults(contract, platform, log, strictParity = false) {
  if (!['android', 'ios'].includes(platform)) throw new Error(`Unknown platform: ${platform}`);
  if (contract.version !== 1 || !Array.isArray(contract.scenarios) || contract.scenarios.length === 0) {
    throw new Error('Invalid smoke contract');
  }
  const scenarios = new Map();
  for (const scenario of contract.scenarios) {
    if (!scenario || typeof scenario.id !== 'string' || !/^[a-z0-9-]+$/.test(scenario.id) ||
        scenarios.has(scenario.id) || typeof scenario.outcome !== 'string' || !scenario.outcome.trim() ||
        !['required', 'pending'].includes(scenario.android) || !['required', 'pending'].includes(scenario.ios)) {
      throw new Error(`Invalid smoke scenario: ${scenario?.id}`);
    }
    scenarios.set(scenario.id, scenario);
  }

  const seen = new Set();
  for (const line of log.split(/\r?\n/)) {
    const position = line.indexOf(marker);
    if (position === -1) continue;
    const id = line.slice(position + marker.length).trim();
    if (!scenarios.has(id)) throw new Error(`Unknown smoke result: ${id}`);
    if (seen.has(id)) throw new Error(`Duplicate smoke result: ${id}`);
    if (scenarios.get(id)[platform] !== 'required') throw new Error(`Unexpected result for pending scenario: ${id}`);
    seen.add(id);
  }
  const missing = [...scenarios.values()].filter(scenario => scenario[platform] === 'required' && !seen.has(scenario.id));
  const pending = [...scenarios.values()].filter(scenario => scenario[platform] === 'pending');
  if (missing.length) throw new Error(`Missing required ${platform} results: ${missing.map(item => item.id).join(', ')}`);
  if (strictParity && pending.length) throw new Error(`Pending ${platform} scenarios: ${pending.map(item => item.id).join(', ')}`);
  return { passed: [...seen], pending: pending.map(item => item.id) };
}

if (require.main === module) {
  try {
    const [platform, logFile, option] = process.argv.slice(2);
    if (!logFile || (option && option !== '--strict-parity')) {
      throw new Error('Usage: node tests/smoke-contract.js <android|ios> <log-file> [--strict-parity]');
    }
    const result = verifyResults(spec, platform, fs.readFileSync(path.resolve(logFile), 'utf8'), option === '--strict-parity');
    console.log(`${platform}: ${result.passed.length} required smoke scenarios passed`);
    if (result.pending.length) console.log(`${platform} pending: ${result.pending.join(', ')}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { marker, verifyResults };