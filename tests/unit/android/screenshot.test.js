const assert = require('node:assert/strict');
const test = require('node:test');
const {
    parseOptions, parseRenderedChapter, getPngDimensions, findEmulator
} = require('../../../scripts/android/screenshot');
const { planRuns } = require('../../../scripts/android/screenshot-set');
const set = require('../../../scripts/android/screenshots.json');

const locales = ['en', 'de'];
const args = ['--passage', 'John.3', '--tags', 'Love,Salvation',
    '--assign', 'Love:John.3.16;Salvation:John.3.16,John.3.17'];

test('parses Android screenshot options and shared assignments', () => {
    const options = parseOptions(args, locales);
    assert.deepEqual(options.tags, ['Love', 'Salvation']);
    assert.deepEqual(options.assignments, [
        { tag: 'Love', verse: 16 }, { tag: 'Salvation', verse: 16 }, { tag: 'Salvation', verse: 17 }
    ]);
    assert.equal(options.scrollTo, 16);
    assert.equal(options.orientation, 'portrait');
    assert.equal(parseOptions([...args, '--no-red-letters'], locales).redLetters, false);
});

test('rejects invalid Android screenshot options', () => {
    for (const invalid of [
        [],
        ['--passage', 'John'],
        ['--passage', 'John.3', '--locale', 'xx'],
        ['--passage', 'John.3', '--theme', 'blue'],
        ['--passage', 'John.3', '--orientation', 'diagonal']
    ]) assert.throws(() => parseOptions(invalid, locales), Error);
});

test('reads rendered verses for Android chapter seeding', () => {
    const html = '<div class="verse-box" abs-verse-nr="91" verse-bible-book-short="John">' +
        '<a class="nav" name="verse-list-tabs-1-1 John 3:16"></a>' +
        '<div class="verse-reference-content">3,16</div></div>';
    assert.deepEqual(parseRenderedChapter(html, 'John', 3),
        [{ verse: 16, absolute: 91, label: '3,16', anchor: 'verse-list-tabs-1-1 John 3:16' }]);
});

test('reads screenshot PNG dimensions', () => {
    const png = Buffer.alloc(24);
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png);
    png.writeUInt32BE(1080, 16);
    png.writeUInt32BE(1920, 20);
    assert.deepEqual(getPngDimensions(png), { width: 1080, height: 1920 });
});

test('selects exactly one running emulator', () => {
    const adb = args => args[0] === 'devices'
        ? 'List of devices attached\nemulator-5554\tdevice\nemulator-5556\tdevice\n'
        : '';
    assert.throws(() => findEmulator(adb, {}), /exactly one running emulator/);
    assert.equal(findEmulator(adb, { ANDROID_SERIAL: 'emulator-5556' }), 'emulator-5556');
});

test('plans Android screenshot sets', () => {
    const runs = planRuns(set, { outputDirectory: '/tmp/screenshots', timestamp: 'test' });
    assert.equal(runs.length, set.devices.length * set.languages.length * set.themes.length * set.screenshots.length);
    assert.equal(new Set(runs.map(run => run.output)).size, runs.length);
    for (const { args } of runs) assert.doesNotThrow(() => parseOptions(args, locales));
    assert.throws(() => planRuns({ ...set, screenshots: [{ name: '../x', passage: 'John.3' }] }), /Invalid screenshot name/);
});
