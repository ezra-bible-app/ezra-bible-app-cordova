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
    assert.equal(config.lastUsedVersion, require('../../../ezra-bible-app/package.json').version);
    assert.equal(config.lastCloudSyncResult, '');
    const cache = fixtureCache();
    assert.equal(cache.cacheLocale, 'en');
    const tab = cache.tabConfiguration[0];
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

test('Android fixture transfers KJV in the native Android SWORD directory', context => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-android-sword-test-'));
    context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const apk = path.join(directory, 'app.apk');
    fs.writeFileSync(apk, 'apk');
    fs.writeFileSync(path.join(directory, 'KJV.zip'), 'archive');
    let transferred = false;
    const execute = (command, args, options = {}) => {
        if (command === 'adb') {
            if (args[0] === 'devices') return 'List of devices attached\nemulator-5554\tdevice\n';
            if (args.includes('exec-in')) {
                execFileSync('tar', ['-xf', '-', '-C', directory], { input: options.input });
                transferred = true;
            }
            return '';
        }
        if (command === 'unzip' && args[0] === '-Z1') return 'assets/www/nodejs-project/ezra.sqlite\n';
        if (command === 'unzip' && args[0] === '-p') return Buffer.from('database template');
        if (command === 'sqlite3') return '';
        if (command === 'unzip' && args[0] === '-q') {
            for (const file of ['mods.d/kjv.conf', 'modules/texts/ztext/kjv/nt.bzz']) {
                const target = path.join(args[3], file);
                fs.mkdirSync(path.dirname(target), { recursive: true });
                fs.writeFileSync(target, 'fixture');
            }
            return '';
        }
        return execFileSync(command, args, options);
    };
    prepare(['--apk', apk, '--module-cache', directory], execute);
    assert.equal(transferred, true);
    for (const file of ['mods.d/kjv.conf', 'modules/texts/ztext/kjv/nt.bzz']) {
        assert.equal(fs.readFileSync(path.join(directory, 'ezra/sword', file), 'utf8'), 'fixture');
    }
    assert.equal(fs.existsSync(path.join(directory, 'ezra/.sword')), false);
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
    assert.ok(fs.existsSync(path.join(fixture, 'sword/mods.d/kjv.conf')));
    assert.ok(calls.some(args => args.includes('exec-in')));
});