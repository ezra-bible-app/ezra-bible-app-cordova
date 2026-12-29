const fs = require('fs');
const path = require('path');

const spec = require('../tests/smoke/scenarios.json');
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
      throw new Error('Usage: node scripts/smoke-contract.js <android|ios> <log-file> [--strict-parity]');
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