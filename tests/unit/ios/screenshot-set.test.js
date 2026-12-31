const assert = require('node:assert/strict');
const test = require('node:test');
const { formatTimestamp, planRuns } = require('../../../scripts/ios/screenshot-set');
const { parseOptions } = require('../../../scripts/ios/screenshot');
const set = require('../../../scripts/ios/screenshots.json');

test('the tracked screenshot set is valid', () => {
    const runs = planRuns(set, { fresh: true, outputDirectory: '/tmp/screenshots', timestamp: '2026-12-31_12-34-56' });
    assert.equal(runs.length, set.devices.length * set.languages.length * set.themes.length * set.screenshots.length);
    for (const { args } of runs) parseOptions(args, ['en']);
    assert.equal(new Set(runs.map(run => run.output)).size, runs.length);
    assert.equal(runs.filter(run => run.args.includes('--reset')).length, set.devices.length);
    assert.equal(runs.filter(run => !run.args.includes('--skip-build')).length, set.devices.length);
    for (const run of runs) {
        const options = parseOptions(run.args, ['en']);
        assert.equal(options.orientation, run.args[run.args.indexOf('--device') + 1].startsWith('iPad') ? 'landscape' : 'portrait');
    }
    assert.ok(runs.every(run => run.args.includes('--scroll-to') && run.args.includes(set.screenshots[0].topVerse)));
    assert.ok(runs.every(run => run.args.includes('--selected-verse') && run.args.includes(set.screenshots[0].selectedVerse)));
    assert.ok(runs.every(run => run.args.includes('--no-red-letters')));
    assert.ok(runs.every(run => run.output.includes('iPhone-') || run.output.includes('iPad-')));
    assert.ok(runs.every(run => run.output.includes('/2026-12-31_12-34-56/')));
    assert.equal(formatTimestamp(new Date(2026, 11, 31, 12, 34, 56)), '2026-12-31_12-34-56');
});

test('a screenshot entry can override its inferred orientation', () => {
    const portraitSet = {
        ...set,
        devices: ['iPad Pro 13-inch (M5)'],
        themes: ['light'],
        screenshots: [{ ...set.screenshots[0], orientation: 'portrait' }]
    };
    const [run] = planRuns(portraitSet, { outputDirectory: '/tmp/screenshots', timestamp: 'test' });
    assert.deepEqual(run.args.slice(run.args.indexOf('--orientation'), run.args.indexOf('--orientation') + 2),
        ['--orientation', 'portrait']);
    assert.equal(parseOptions(run.args, ['en']).orientation, 'portrait');
});

test('rejects unsafe names and empty lists', () => {
    assert.throws(() => planRuns({ ...set, screenshots: [{ name: '../x', passage: 'John.3' }] }), /Invalid screenshot name/);
    assert.throws(() => planRuns({ ...set, devices: [] }), /devices/);
});
