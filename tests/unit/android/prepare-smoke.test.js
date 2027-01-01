const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { prepare, templateEntry, fixtureConfig, fixtureCache } = require('../../../scripts/android/prepare-smoke');
const { annotationsFixture, chapterFixture } = require('../../scenarios.json');

test('Android fixture selects exactly one APK database template', () => {
    assert.equal(templateEntry('assets/nodejs-project/ezra.sqlite\nother'), 'assets/nodejs-project/ezra.sqlite');
    assert.throws(() => templateEntry('other'), /found 0/);
    assert.throws(() => templateEntry('a/nodejs-project/ezra.sqlite\nb/nodejs-project/ezra.sqlite'), /found 2/);
});

test('Android fixture starts with disabled reporting and the shared chapter and annotations', () => {
    const config = fixtureConfig();
    assert.equal(config.firstStartDone, false);
    assert.equal(config.sendCrashReports, false);
    const tab = fixtureCache().tabConfiguration[0];
    assert.equal(tab.book, chapterFixture.book);
    assert.equal(tab.chapter, chapterFixture.chapter);
    assert.equal(tab.bibleTranslationId, chapterFixture.module);
    assert.ok(tab.cachedText.includes(chapterFixture.verseText));
    for (const tag of annotationsFixture.tags) assert.ok(tab.cachedText.includes(tag.title));
    for (const note of annotationsFixture.notes) assert.ok(tab.cachedText.includes(note.text));
});

test('Android fixture refuses an installed app before touching device data', context => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-android-seed-test-'));
    context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const apk = path.join(directory, 'app.apk');
    fs.writeFileSync(apk, 'apk');
    const calls = [];
    const execute = (command, args) => {
        calls.push([command, ...args]);
        if (args[0] === 'devices') return 'List of devices attached\nemulator-5554\tdevice\n';
        if (args.includes('packages')) return 'package:net.ezrabibleapp.cordova\n';
        throw new Error('Unexpected device operation');
    };
    assert.throws(() => prepare(['--apk', apk], execute), /fresh disposable emulator/);
    assert.equal(calls.length, 2);
});

test('Android fixture seeds the APK database and transfers its archive', {
    skip: spawnSync('sqlite3', ['-version']).status !== 0
}, context => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-android-fixture-test-'));
    context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const apk = path.join(directory, 'app.apk');
    const cache = path.join(directory, 'cache');
    fs.writeFileSync(apk, 'apk');
    fs.mkdirSync(cache);
    fs.writeFileSync(path.join(cache, 'KJV.zip'), 'archive');
    const template = path.resolve(__dirname, '../../../ezra-bible-app/ezra.sqlite');
    const calls = [];
    const execute = (command, args, options = {}) => {
        if (command === 'adb') {
            calls.push(args);
            if (args[0] === 'devices') return 'List of devices attached\nemulator-5554\tdevice\n';
            if (args.includes('packages')) return '';
            if (args.includes('exec-in')) {
                execFileSync('tar', ['-xf', '-', '-C', directory], { input: options.input });
            }
            return '';
        }
        if (command === 'unzip' && args[0] === '-Z1') return 'assets/www/nodejs-project/ezra.sqlite\n';
        if (command === 'unzip' && args[0] === '-p') return fs.readFileSync(template);
        if (command === 'unzip' && args[0] === '-q') {
            const sword = args[3];
            for (const file of ['mods.d/kjv.conf', 'modules/texts/ztext/kjv/nt.bzz']) {
                const target = path.join(sword, file);
                fs.mkdirSync(path.dirname(target), { recursive: true });
                fs.writeFileSync(target, 'fixture');
            }
            return '';
        }
        return execFileSync(command, args, options);
    };
    prepare(['--apk', apk, '--module-cache', cache], execute);
    const fixture = path.join(directory, 'ezra');
    const tags = execFileSync('sqlite3', [path.join(fixture, 'ezra.sqlite'), 'SELECT COUNT(*) FROM Tags;'], { encoding: 'utf8' }).trim();
    assert.equal(tags, '3');
    assert.equal(JSON.parse(fs.readFileSync(path.join(fixture, 'config.json'))).sendCrashReports, false);
    assert.ok(fs.existsSync(path.join(fixture, '.sword/mods.d/kjv.conf')));
    assert.ok(calls.some(args => args.includes('exec-in')));
});