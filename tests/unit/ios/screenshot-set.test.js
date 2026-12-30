const assert = require('node:assert/strict');
const test = require('node:test');
const { planRuns } = require('../../../scripts/ios/screenshot-set');
const { parseOptions } = require('../../../scripts/ios/screenshot');
const set = require('../../../scripts/ios/screenshots.json');

test('the tracked screenshot set is valid', () => {
    const runs = planRuns(set, { fresh: true });
    assert.equal(runs.length, set.devices.length * set.languages.length * set.themes.length * set.screenshots.length);
    for (const { args } of runs) parseOptions(args, ['en']);
    assert.equal(new Set(runs.map(run => run.output)).size, runs.length);
    assert.equal(runs.filter(run => run.args.includes('--reset')).length, set.devices.length);
    assert.equal(runs.filter(run => !run.args.includes('--skip-build')).length, set.devices.length);
});

test('rejects unsafe names and empty lists', () => {
    assert.throws(() => planRuns({ ...set, screenshots: [{ name: '../x', passage: 'John.3' }] }), /Invalid screenshot name/);
    assert.throws(() => planRuns({ ...set, devices: [] }), /devices/);
});
